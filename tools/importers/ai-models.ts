import type { LifecycleEvent, RegistryV2Rule } from "../../src/registry.js";
import { evidenceDates } from "../sources/source-date.js";
import { pageText } from "../vendor-drift/content.js";
import { isoDate } from "./canonical.js";
import type { DraftRule, Importer } from "./types.js";

export const modelSources = {
  "openai-api": { title: "OpenAI API deprecations", url: "https://developers.openai.com/api/docs/deprecations.md" },
  "anthropic-api": {
    title: "Claude API model deprecations",
    url: "https://platform.claude.com/docs/en/about-claude/model-deprecations.md",
  },
  "gemini-api": { title: "Gemini API deprecations", url: "https://aistudio.google.com/docs/deprecations.md" },
  "aws-bedrock": {
    title: "Amazon Bedrock model lifecycle (Legacy)",
    url: "https://docs.aws.amazon.com/bedrock/latest/userguide/model-lifecycle-legacy.md",
  },
} as const;

export type ModelProvider = keyof typeof modelSources;
type Notice = {
  model: string;
  event: LifecycleEvent;
  deadline?: string;
  announced?: string;
  estimated?: true;
  successors?: string[];
  region?: string;
  aliasOf?: string;
  requiresPro?: true;
};

const directModelId = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/u;
const bedrockModelId = /^[a-z0-9-]+\.[a-z0-9.-]+(?::\d+)?$/u;
const regionId = /^[a-z]{2}(?:-[a-z]+)+-\d+$/u;

function exactDay(text: string) {
  const [date, extra] = evidenceDates(text);
  return !extra && date?.precision === "day" && date.text === text ? date.iso : undefined;
}

function codes(text: string) {
  return [...text.matchAll(/`([^`]+)`/gu)].map((match) => match[1]!).filter((id) => directModelId.test(id));
}

function markdownRows(text: string) {
  return [...text.matchAll(/^\|([^\n]*)\|[ \t]*$/gmu)].map((row) => row[1]!.split("|").map((cell) => cell.trim()));
}

function openaiNotices(body: string): Notice[] {
  const notices: Notice[] = [];
  for (const section of body.split(/^## /mu).slice(1)) {
    const upcoming = section.startsWith("Upcoming deprecations\n");
    if (!upcoming && !section.startsWith("Past deprecations\n")) continue;
    for (const row of markdownRows(section)) {
      if (row.length !== (upcoming ? 5 : 4) || (upcoming && row[2] !== "Deprecated")) continue;
      const deadline = exactDay(row[0]!.replace(/^\*\*|\*\*$/gu, ""));
      const announced = exactDay(row.at(-1)!);
      if (!deadline || !announced) continue;
      const affected = row[1]!.replaceAll(/<a\s+id="[^"]+"><\/a>/gu, "");
      // Each candidate must be a model selector, not a training operation or an API route.
      if (!/^`[^`]+`(?:, `[^`]+`)*(?: \(including .*\)| Historical price .*)?$/u.test(affected)) continue;
      const successorCell = row.at(-2)!;
      const successors = codes(successorCell);
      const requiresPro = successorCell.includes("`reasoning.mode: pro`");
      for (const model of codes(affected)) {
        notices.push({
          model,
          event: upcoming ? "scheduled-end-of-life" : "end-of-life",
          deadline,
          announced,
          successors,
          ...(requiresPro && { requiresPro: true }),
        });
      }
    }
  }
  return notices;
}

function anthropicNotices(body: string): Notice[] {
  const notices: Notice[] = [];
  const status = new Map(
    markdownRows(body)
      .filter(([model, state]) => model?.startsWith("claude-") && state)
      .map(([model, state, deprecated, retirement]) => [model!, { state, deprecated, retirement }]),
  );
  for (const section of body.split(/^### /mu).slice(1)) {
    const announced = exactDay(section.split(":")[0]!);
    if (!announced) continue;
    const tables = markdownRows(section).filter((row) => row.length === 3 && row[0] !== "Retirement date");
    for (const [day, affected, target] of tables) {
      const deadline = exactDay(day!);
      const [model, other] = codes(affected!);
      if (!deadline || !model || other) continue;
      const listed = status.get(model);
      const retired = /\b(?:was|were) retired\b/u.test(section) || listed?.state === "Retired";
      const event = retired ? "end-of-life" : "scheduled-end-of-life";
      if (!retired && (listed?.state !== "Deprecated" || exactDay(listed.retirement ?? "") !== deadline)) continue;
      const notice: Notice = { model, event, deadline, announced, successors: codes(target!) };
      notices.push(notice);
      // Anthropic names these same-model aliases inside the notice, including any unversioned selector.
      if (tables.filter(([date]) => exactDay(date!)).length === 1) {
        for (const alias of section.matchAll(/This retirement (?:also )?includes `([^`]+)`/gu)) {
          if (directModelId.test(alias[1]!)) notices.push({ ...notice, model: alias[1]!, aliasOf: model });
        }
      }
    }
  }
  for (const [model, { state, deprecated, retirement }] of status) {
    if (state !== "Deprecated" || retirement !== "To be announced" || !directModelId.test(model)) continue;
    const announced = exactDay(deprecated ?? "");
    if (announced) notices.push({ model, event: "deprecated", announced });
  }
  return notices;
}

function geminiNotices(body: string): Notice[] {
  const notices: Notice[] = [];
  let section = "";
  const states = body.split(/(^#{2,3} [^\n]+$)/mu);
  for (const part of states) {
    if (part.startsWith("##")) {
      section = part;
      if (section.startsWith("## Managed agents")) break;
      continue;
    }
    const retired = section.startsWith("### Deprecated models");
    for (const table of part.matchAll(/<table>([\s\S]*?)<\/table>/gu)) {
      const rows = [...table[1]!.matchAll(/<tr>([\s\S]*?)<\/tr>/gu)].map((row) =>
        [...row[1]!.matchAll(/<t[dh]>([\s\S]*?)<\/t[dh]>/gu)].map((cell) => pageText(cell[1]!)),
      );
      const [header, ...entries] = rows;
      if (header?.join("|") !== "Model|Release date|Shutdown date|Recommended replacement") continue;
      for (const [affected, , day, replacement] of entries) {
        const [model, other] = codes(affected ?? "");
        const deadline = exactDay(day ?? "");
        if (!model || other || !deadline || replacement === undefined) continue;
        if (replacement.includes("automatically route")) {
          // The direct identifier still routes requests for existing projects.
          const [target] = codes(replacement);
          if (target) notices.push({ model, event: "deprecated", successors: [target] });
          continue;
        }
        notices.push({
          model,
          event: retired ? "end-of-life" : "scheduled-end-of-life",
          deadline,
          ...(!retired && { estimated: true }),
          successors: codes(replacement),
        });
      }
    }
  }
  return notices;
}

function bedrockNotices(body: string): Notice[] {
  const notices: Notice[] = [];
  for (const section of body.split(/^\*\*Models /mu).slice(1)) {
    const retired = section.startsWith("that have reached EOL**");
    if (!retired && !section.startsWith("with a scheduled EOL date**")) continue;
    for (const row of section.split(/^- \*\*/mu).slice(1)) {
      const identities = /^\s*- \*\*Model ID:\*\* ([^\n]+)$/mu
        .exec(row)?.[1]
        ?.split(", ")
        .map((id) => id.replace(/ \(bedrock-(?:runtime|mantle)\)$/u, ""));
      if (!identities?.every((id) => bedrockModelId.test(id))) continue;
      for (const dates of row.split(/^ *- \*\*Regions:\*\* /mu).slice(1)) {
        const regionList = dates.split(/ \/ |\n/u, 1)[0]!.split(", ");
        const deadline = exactDay(/\*\*EOL date:\*\* ([^\n/]+)/u.exec(dates)?.[1]?.trim() ?? "");
        const announced = exactDay(/\*\*Legacy date:\*\* ([^\n/]+)/u.exec(dates)?.[1]?.trim() ?? "");
        if (!deadline || !regionList.every((region) => regionId.test(region))) continue;
        for (const region of regionList) {
          for (const model of identities) {
            notices.push({
              model,
              region,
              event: retired ? "end-of-life" : "scheduled-end-of-life",
              deadline,
              ...(announced && { announced }),
            });
          }
        }
      }
    }
  }
  return notices;
}

const readers = {
  "openai-api": openaiNotices,
  "anthropic-api": anthropicNotices,
  "gemini-api": geminiNotices,
  "aws-bedrock": bedrockNotices,
};

function modelPurl(provider: ModelProvider, id: string, region?: string) {
  return `pkg:generic/${provider}/${region ? `${region}/` : ""}${id}`;
}

export function modelDrafts(provider: ModelProvider, body: string, day: string) {
  const rules = new Map<string, DraftRule>();
  const disagreements = new Set<string>();
  const source = modelSources[provider];
  const notices = readers[provider](body);
  const ended = new Set(
    notices
      .filter(({ event }) => event === "end-of-life" || event === "deprecated")
      .map(({ model, region }) => modelPurl(provider, model, region)),
  );
  for (const notice of notices) {
    const { model, event, region, deadline, estimated, announced, aliasOf } = notice;
    const id = `ai-models.${provider}.${region ? `${region}.` : ""}${model.replaceAll(":", "-")}.${deadline ? "shutdown" : "deprecation"}`;
    const purl = modelPurl(provider, model, region);
    const candidates: NonNullable<RegistryV2Rule["replacements"]> = [...new Set(notice.successors ?? [])]
      .filter((target) => target !== model && target !== aliasOf)
      .map((name) => ({
        purl: modelPurl(provider, name, region),
        kind: "successor",
        name,
        ...(notice.requiresPro && { note: "Use reasoning.mode set to pro in the Responses API." }),
      }));
    const replacements = candidates.filter(({ purl }) => !ended.has(purl));
    const historicalSuccessors = candidates.filter(({ purl }) => ended.has(purl)).map(({ purl }) => purl);
    const summary =
      event === "deprecated"
        ? "The provider lists this model ID as deprecated."
        : event === "end-of-life"
          ? "The provider lists this model ID as retired."
          : estimated
            ? "The provider publishes this as the earliest possible shutdown date."
            : "The provider lists a shutdown date for this model ID.";
    const draft: DraftRule = {
      id,
      ecosystem: "ai-models",
      purl,
      vers: `vers:lexicographic/${model}`,
      event,
      title: `${model}${region ? ` in ${region}` : ""} ${event === "deprecated" ? "deprecation" : "shutdown"}`,
      summary,
      severity: event === "end-of-life" ? "high" : "low",
      ...(deadline
        ? { deadline }
        : {
            noDeadline: {
              reason: provider === "anthropic-api" ? "vendor-states-no-date" : "vendor-gives-no-date",
              source: source.url,
              checkedAt: day,
            },
          }),
      singleSource: {
        reason: "sole-publisher",
        note: `${source.title} is the serving provider's lifecycle notice for this model scope.`,
      },
      ...(estimated && { estimated }),
      ...((announced || aliasOf || historicalSuccessors.length) && {
        "x-model-notice": {
          ...(announced && { announcedAt: announced }),
          ...(aliasOf && { aliasOf: modelPurl(provider, aliasOf, region) }),
          ...(historicalSuccessors.length && { historicalSuccessors }),
        },
      }),
      ...(replacements.length
        ? { replacements, replacement: replacements.map(({ name }) => name).join(" or ") }
        : { noSuccessor: { reason: "vendor-names-none", source: source.url } }),
      sources: [{ ...source, accessedAt: day }],
    };
    const previous = rules.get(id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(draft)) disagreements.add(id);
    rules.set(id, draft);
  }
  for (const id of disagreements) rules.delete(id);
  return {
    rules: [...rules.values()],
    notes: rules.size
      ? [...disagreements].sort().map((id) => `Conflicting lifecycle rows for ${id}`)
      : [`No unambiguous model notices recognized at ${source.url}`],
  };
}

export const modelImporters: Importer[] = (Object.keys(modelSources) as ModelProvider[]).map((provider) => {
  const source = modelSources[provider];
  return {
    id: `models-${provider}`,
    ecosystem: "ai-models",
    provenanceMethod: "upstream",
    description: `Official model notices from ${source.title}`,
    sources: [source],
    async import(context) {
      return modelDrafts(provider, await context.fetchText(source.url), isoDate(context.now));
    },
  };
});
