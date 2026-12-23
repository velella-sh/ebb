// Independent readers of the four model lifecycle pages. They share no code with the importer that wrote the rules.
import type { RegistryV2Rule as Rule } from "../../src/registry.js";
import type { Read, Verdict } from "./verify-registry.js";
import { tables } from "./verify-vendor.js";

const pages = {
  "models-openai-api": "https://developers.openai.com/api/docs/deprecations.md",
  "models-anthropic-api": "https://platform.claude.com/docs/en/about-claude/model-deprecations.md",
  "models-gemini-api": "https://aistudio.google.com/docs/deprecations.md",
  "models-aws-bedrock": "https://docs.aws.amazon.com/bedrock/latest/userguide/model-lifecycle-legacy.md",
};
type Page = keyof typeof pages;
/** One statement a page makes about a model. No `state` means the date decides it. */
type Claim = {
  date?: string | undefined;
  state?: "retired" | "scheduled" | "deprecated";
  successors?: string[];
  estimated?: boolean;
  routed?: boolean;
  notice?: string | undefined;
};

function day(text: string) {
  const raw = text.match(/\b[A-Z][a-z]{2,8} \d{1,2}, \d{4}\b/)?.[0];
  if (raw) return new Date(raw + " UTC").toISOString().slice(0, 10);
}
function ids(text: string) {
  return [...text.matchAll(/`([^`\s]+)`/g)].map((match) => match[1]!);
}
/** Model IDs offered as replacements; parenthesised remarks are commentary. */
function offered(cell: string) {
  let text = cell,
    previous: string;
  do {
    previous = text;
    text = text.replace(/\([^()]*\)/g, "");
  } while (text !== previous);
  return ids(text);
}
function rows(block: string) {
  return block
    .split("\n")
    .filter((line) => line.startsWith("|") && !/^[|\s:-]+$/.test(line))
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
}

function openai(body: string, model: string): Claim[] {
  const claims: Claim[] = [];
  let head: string[] = [],
    past = false;
  for (const line of body.split("\n")) {
    if (line.startsWith("## ")) past = line.startsWith("## Past");
    if (!line.startsWith("|")) continue;
    const [row] = rows(line);
    if (!row) continue;
    if (row[0] === "Shutdown date") {
      head = row;
      continue;
    }
    const column = (name: RegExp) => row[head.findIndex((cell) => name.test(cell))] ?? "";
    const cell = column(/^Affected model/)
      .replace(/<a [^>]*><\/a>/g, "")
      .replace(/Historical price.*/, "");
    // A cell that starts with words describes a feature or a fine-tuning cutoff, not the model.
    if (!cell.startsWith("`") || !ids(cell).includes(model)) continue;
    const when = column(/^Shutdown date/);
    claims.push({
      date: day(when),
      state: past ? "retired" : "scheduled",
      successors: offered(column(/replacement/i)),
      estimated: /estimate/i.test(when),
      notice: day(column(/^Notice date/)),
    });
  }
  const latest = claims
    .map((claim) => claim.notice ?? "")
    .sort()
    .at(-1);
  return claims.filter((claim) => (claim.notice ?? "") === latest);
}

function anthropic(body: string, model: string): Claim[] {
  const status = new Map(rows(body).map((row) => [row[0], row] as const));
  const claims: Claim[] = [];
  for (const section of body.split("\n### ").slice(1)) {
    const alias = section.match(/This retirement includes `([^`]+)`/)?.[1];
    for (const row of rows(section)) {
      const listed = ids(row[1] ?? "")[0];
      if (!listed || (listed !== model && alias !== model)) continue;
      // The status table only keeps recent models; for older ones the date decides.
      const current = status.get(listed)?.[1];
      const state = current === "Retired" ? "retired" : current === "Deprecated" ? "scheduled" : undefined;
      claims.push({ date: day(row[0]!), ...(state && { state }), successors: ids(row[2] ?? "") });
    }
  }
  const current = status.get(model);
  if (!claims.length && current?.[1] === "Deprecated" && !day(current[3] ?? ""))
    claims.push({ state: "deprecated", successors: [] });
  return claims;
}

function gemini(body: string, model: string): Claim[] {
  const earliest = /earliest\s+possible/i.test(body);
  return tables(body).flatMap(([head, ...table]) => {
    const column = head?.findIndex((cell) => /^Shutdown date/i.test(cell)) ?? -1;
    const replacement = head?.findIndex((cell) => /replacement/i.test(cell)) ?? -1;
    if (column < 0 || replacement < 0) return [];
    return table
      .filter((row) => ids(row[0] ?? "")[0] === model)
      .map((row) => ({
        date: day(row[column] ?? ""),
        successors: offered(row[replacement] ?? ""),
        estimated: earliest,
        // The page dates a change of routing, which is not plainly a shutdown of the ID.
        routed: /\broutes?\b/i.test(row[replacement] ?? ""),
      }));
  });
}

function bedrock(body: string, model: string, region: string): Claim[] {
  const [scheduled = "", retired = ""] = body.split("**Models that have reached EOL**");
  return (
    [
      ["scheduled", scheduled],
      ["retired", retired],
    ] as const
  ).flatMap(([state, section]) =>
    section.split(/\n- \*\*/).flatMap((block) => {
      const listed = block
        .match(/\*\*Model ID:\*\* (.*)/)?.[1]
        ?.replace(/\([^)]*\)/g, "")
        .split(",")
        .map((id) => id.trim().replaceAll("\\", ""));
      if (!listed?.includes(model)) return [];
      // Dates either follow each Regions list on one line, or sit on their own lines below it.
      return block.split("**Regions:**").flatMap((part, index) => {
        if (
          !index ||
          !part
            .split(/\n| \/ /)[0]!
            .split(",")
            .some((item) => item.trim() === region)
        )
          return [];
        return [{ date: day(part.match(/\*\*EOL date:\*\*[^/\n]*/)?.[0] ?? ""), state, successors: [] }];
      });
    }),
  );
}

export function inspectModel(rule: Rule, page: Page, body: string): Verdict {
  const path = decodeURIComponent(rule.purl.replace(/^pkg:generic\/[^/]+\//, "")).split("/");
  const model = path.at(-1)!;
  const claims =
    page === "models-openai-api"
      ? openai(body, model)
      : page === "models-anthropic-api"
        ? anthropic(body, model)
        : page === "models-gemini-api"
          ? gemini(body, model)
          : bedrock(body, model, path[0]!);
  const claim = claims[0];
  // Absent, or listed twice with different terms: the page does not settle the rule.
  if (!claim || claims.some((other) => JSON.stringify(other) !== JSON.stringify(claim))) return "unverified";
  if (rule.vers !== "vers:lexicographic/" + model) return "disagree";
  if (claim.routed && !rule.deadline && rule.event === "deprecated") return "unverified";
  if (rule.deadline !== claim.date) return "disagree";
  const state =
    claim.state ?? (!claim.date ? "deprecated" : claim.date <= rule.provenance.reviewedAt ? "retired" : "scheduled");
  const event = { retired: "end-of-life", scheduled: "scheduled-end-of-life", deprecated: "deprecated" }[state];
  if (rule.event !== event) return "disagree";
  if (state === "scheduled" && !!rule.estimated !== !!claim.estimated) return "disagree";
  const notice = rule["x-model-notice"] as { aliasOf?: string; historicalSuccessors?: string[] } | undefined;
  const name = (purl: string) => purl.split("/").at(-1)!;
  const claimed = [
    ...(rule.replacements ?? []).map((item) => name(item.purl!)),
    ...(notice?.historicalSuccessors ?? []).map(name),
  ];
  const own = [model, notice?.aliasOf && name(notice.aliasOf)];
  const listed = claim.successors!.filter((id) => !own.includes(id));
  return JSON.stringify([...new Set(claimed)].sort()) === JSON.stringify([...new Set(listed)].sort())
    ? "agree"
    : "disagree";
}

const requests = new Map<string, Promise<string>>();
function once(url: string, read: Read) {
  const response = requests.get(url) ?? read(url);
  requests.set(url, response);
  // A transient failure must not decide the rest of the group.
  response.catch(() => requests.delete(url));
  return response;
}

export async function verifyModels(rule: Rule, read: Read): Promise<Verdict | undefined> {
  const page = rule.provenance.importer as Page;
  if (!Object.hasOwn(pages, page)) return;
  // The live page first: it is what the vendor states now. The recorded copy only fills in for rows it dropped.
  for (const url of [pages[page], ...rule.sources.map((source) => source.archiveUrl)]) {
    if (!url?.startsWith("https://")) continue;
    const body = await once(url, read).catch(() => undefined);
    const verdict = body === undefined ? "unverified" : inspectModel(rule, page, body);
    if (verdict !== "unverified") return verdict;
  }
  return "unverified";
}
