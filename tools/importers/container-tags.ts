import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { deadlineForVersion, isComponentRule, isIsoDate, type RegistryV2Rule } from "../../src/registry.js";
import { normalizeVers, parseVers, versContains, versionScheme } from "../../src/vers.js";
import { hasArchiveReference } from "../sources/archive-reference.js";
import { isoDate } from "./canonical.js";
import { fingerprint } from "./diff.js";
import { fieldList, parseFields } from "./image-variants.js";
import { fetchJson, type DraftRule, type Importer, type ImporterContext } from "./types.js";

const repository = "https://github.com/docker-library/official-images";
const api = "https://api.github.com/repos/docker-library/official-images";
const raw = "https://raw.githubusercontent.com/docker-library/official-images";
const imageName = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;
const hash = /^[0-9a-f]{40}$/;
const tagName = /^[\w][\w.-]{0,127}$/;
const stableTag = /^(\d+)(?:\.(\d+)(?:\.(\d+))?)?(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const developmentSuffix = /(?:^|[.-])(?:alpha|beta|rc|ea|preview|snapshot)[0-9]*(?:$|[.-])/i;
const endedEvents = new Set(["end-of-life", "end-of-support"]);
const root = new URL("../../../", import.meta.url);

export interface ImageSelection {
  commit: string;
  observedAt: string;
  images: { name: string; blob: string; status: "linked" | "policy" | "none"; url?: string; reason?: string }[];
}

export interface ImageMapping {
  registry: string;
  purl: string;
  precision: "major" | "minor";
  ruleIds: string[];
  sourceUrls: string[];
  note: string;
  nextLine?: Record<string, string>;
}

export interface ObservedTag {
  tag: string;
  version: string;
}

export interface ImageTagSnapshot {
  commit: string;
  observedAt: string;
  files: { name: string; blob: string; tags: ObservedTag[] }[];
  notes: string[];
}

export interface EndedTagLine {
  name: string;
  line: string;
  tags: ObservedTag[];
  claim: Pick<RegistryV2Rule, "id" | "title" | "event"> & { deadline: string };
  source: Pick<RegistryV2Rule["sources"][number], "url" | "title">;
}

const manualTomcatDates: Record<string, { deadline: string; url: string }> = {
  "8.5": { deadline: "2024-03-31", url: "https://tomcat.apache.org/tomcat-85-eol.html" },
  "10.0": { deadline: "2022-10-31", url: "https://tomcat.apache.org/tomcat-10.0-eol.html" },
};

export function officialImageUrl(name: string, commit: string): string {
  return `${repository}/blob/${commit}/library/${name}`;
}

export function libraryBlob(text: string): string {
  return createHash("sha1")
    .update(`blob ${Buffer.byteLength(text)}\0`)
    .update(text)
    .digest("hex");
}

/** Resolve numeric aliases only when every declaring block proves the same product version. */
export function observedTags(text: string, name: string): ObservedTag[] {
  const [defaults, ...blocks] = parseFields(text);
  if (!defaults?.has("maintainers") || !blocks.length) throw new Error("Missing Docker library blocks.");
  const claims = new Map<string, Set<string | undefined>>();
  for (const block of blocks) {
    const tags = fieldList(block.get("tags"), tagName);
    if (!tags.length) throw new Error("Missing Tags in Docker library block.");
    const aliases = [...new Set([...tags, ...fieldList(block.get("sharedtags"), tagName)])];
    const versions = new Set(
      aliases.flatMap((tag) => {
        if (name === "eclipse-temurin") {
          const version = /^(\d+\.\d+\.\d+)(?:\.\d+)?_\d+(?:-|$)/.exec(tag)?.[1];
          if (version) return [version];
        }
        if (name === "azul-zulu") {
          const version = /^\d+\.\d+(?:\.\d+)?-(\d+\.\d+\.\d+)(?:\.\d+)?-(?:jdk|jre)(?:-|$)/u.exec(tag)?.[1];
          if (version) return [version];
        }
        const parts = stableTag.exec(tag);
        if (!parts || developmentSuffix.test(parts[4] ?? "")) return [];
        if (parts[3] !== undefined) return [`${parts[1]}.${parts[2]}.${parts[3]}`];
        if (name === "postgres" && parts[2] !== undefined && Number(parts[1]) >= 10) {
          return [`${parts[1]}.${parts[2]}.0`];
        }
        return [];
      }),
    );
    for (const tag of aliases) {
      const parts = stableTag.exec(tag);
      if (!parts || developmentSuffix.test(parts[4] ?? "")) continue;
      const prefix = parts[0].split("-")[0]!;
      const matches = [...versions].filter((version) => version === prefix || version.startsWith(`${prefix}.`));
      const values = claims.get(tag) ?? new Set<string | undefined>();
      values.add(matches.length === 1 ? matches[0] : undefined);
      claims.set(tag, values);
    }
  }
  return [...claims]
    .sort(([left], [right]) => left.localeCompare(right))
    .flatMap(([tag, versions]) => {
      const version = versions.values().next().value;
      return versions.size === 1 && version !== undefined ? [{ tag, version }] : [];
    });
}

export function validateImageSelection(selection: ImageSelection): void {
  const names = new Set(selection.images.map(({ name }) => name));
  if (
    !hash.test(selection.commit) ||
    !isIsoDate(selection.observedAt) ||
    names.size !== selection.images.length ||
    selection.images.some(
      (entry) =>
        !imageName.test(entry.name) ||
        !hash.test(entry.blob) ||
        (entry.status === "none"
          ? entry.url !== undefined || !entry.reason
          : !entry.url?.startsWith("https://") ||
            entry.url.includes("endoflife.date") ||
            (entry.status !== "linked" && (entry.status !== "policy" || !entry.reason))),
    )
  ) {
    throw new Error("Invalid Docker Official Images vendor selection.");
  }
}

export function checkMappings(
  selection: ImageSelection,
  mappings: Record<string, ImageMapping>,
  rules: readonly RegistryV2Rule[],
): void {
  const byId = new Map(rules.map((rule) => [rule.id, rule]));
  const linked = selection.images.filter(({ status }) => status === "linked");
  if (Object.keys(mappings).length !== linked.length) throw new Error("Linked image list differs from the mappings.");
  for (const { name } of linked) {
    const mapping = mappings[name];
    if (
      !mapping?.ruleIds.length ||
      !mapping.note ||
      !mapping.sourceUrls.length ||
      !["major", "minor"].includes(mapping.precision)
    ) {
      throw new Error(`Missing release mapping for ${name}.`);
    }
    for (const id of mapping.ruleIds) {
      const rule = byId.get(id);
      if (
        rule?.purl !== mapping.purl ||
        rule.ecosystem !== mapping.registry ||
        !isComponentRule(rule) ||
        !rule.sources.some(({ url }) => mapping.sourceUrls.includes(url))
      ) {
        throw new Error(`Invalid product rule mapping for ${name}: ${id}.`);
      }
    }
  }
}

export async function collectImageTags(
  context: ImporterContext,
  selection: ImageSelection,
  commit: string,
): Promise<ImageTagSnapshot> {
  validateImageSelection(selection);
  if (!hash.test(commit)) throw new Error("Expected a full Docker Official Images commit.");
  const tree = await fetchJson<{ truncated: boolean; tree: { type: string; path: string; sha: string }[] }>(
    context,
    `${api}/git/trees/${commit}?recursive=1`,
    { redirect: "same-origin" },
  );
  if (tree.truncated) throw new Error("Docker Official Images tree is incomplete.");
  const official = new Map(
    tree.tree
      .filter(({ type, path }) => type === "blob" && path.startsWith("library/"))
      .map(({ path, sha }) => [path.slice(8), sha]),
  );
  const known = new Set(selection.images.map(({ name }) => name));
  const added = [...official.keys()].filter((name) => !known.has(name)).sort();
  const removed = selection.images.filter(({ name }) => !official.has(name)).map(({ name }) => name);
  if (
    commit === selection.commit &&
    (added.length || removed.length || selection.images.some(({ name, blob }) => official.get(name) !== blob))
  ) {
    throw new Error("Docker Official Images tree differs from the pinned selection.");
  }
  const files: ImageTagSnapshot["files"] = [];
  for (const { name, status } of selection.images) {
    const blob = official.get(name);
    if (status === "none" || blob === undefined) continue;
    const text = await context.fetchText(`${raw}/${commit}/library/${name}`);
    if (libraryBlob(text) !== blob) throw new Error(`Docker Official Images blob mismatch for ${name}.`);
    files.push({ name, blob, tags: observedTags(text, name) });
  }
  return {
    commit,
    observedAt: isoDate(context.now),
    files,
    notes: [
      ...added.map((name) => `${name}: new official image awaiting a vendor policy review.`),
      ...removed.map((name) => `${name}: absent from the current official image inventory.`),
    ],
  };
}

/** A headline deadline is only exact when the product rule covers one full mapped line. */
function linkedDeadline(rule: RegistryV2Rule, version: string, mapping: ImageMapping): string | undefined {
  if (rule.releaseLineDeadlines) return deadlineForVersion(rule, version);
  const { scheme, constraints } = parseVers(rule.vers);
  const [major, minor] = version.split(".").map(Number) as [number, number];
  const first = `${major}.${mapping.precision === "major" ? 0 : minor}.0`;
  const next =
    mapping.precision === "major"
      ? `${major + 1}.0.0`
      : (mapping.nextLine?.[`${major}.${minor}`] ?? `${major}.${minor + 1}.0`);
  const compare = versionScheme(scheme).compare;
  const [lower, upper] = constraints;
  return constraints.length === 2 &&
    lower?.comparator === ">=" &&
    compare(lower.version, first) === 0 &&
    upper?.comparator === "<" &&
    compare(upper.version, next) === 0
    ? rule.deadline
    : undefined;
}

function linkedClaim(
  mapping: ImageMapping,
  byId: ReadonlyMap<string, RegistryV2Rule>,
  version: string,
  today: string,
): Omit<EndedTagLine, "name" | "line" | "tags"> | undefined {
  const candidates = mapping.ruleIds.flatMap((id) => {
    const rule = byId.get(id)!;
    if (!endedEvents.has(rule.event) || !versContains(rule.vers, version)) return [];
    const deadline = linkedDeadline(rule, version, mapping);
    const source = rule.sources.find(({ url }) => mapping.sourceUrls.includes(url));
    if (!deadline || deadline > today || !source) return [];
    return [
      {
        claim: { id, title: rule.title, event: rule.event, deadline },
        source: { title: source.title, url: source.url },
      },
    ];
  });
  const first = candidates[0];
  return first &&
    candidates.every(({ claim }) => claim.event === first.claim.event && claim.deadline === first.claim.deadline)
    ? first
    : undefined;
}

/** Match the actual release in each declaring block before choosing a variant tag. */
export function endedImageLines(
  snapshot: ImageTagSnapshot,
  mappings: Record<string, ImageMapping>,
  rules: readonly RegistryV2Rule[],
): EndedTagLine[] {
  const byId = new Map(rules.map((rule) => [rule.id, rule]));
  const lines = new Map<string, EndedTagLine>();
  for (const { name, tags } of snapshot.files) {
    const mapping = mappings[name];
    for (const tag of tags) {
      if (name === "postgres" && Number(tag.version.split(".")[0]) < 10) continue;
      const line = tag.version
        .split(".")
        .slice(0, mapping?.precision === "major" ? 1 : 2)
        .join(".");
      const manual = name === "tomcat" ? manualTomcatDates[line] : undefined;
      const title = `Apache Tomcat ${line}.x end of life`;
      const evidence = mapping
        ? linkedClaim(mapping, byId, tag.version, snapshot.observedAt)
        : manual && snapshot.observedAt >= manual.deadline
          ? {
              claim: {
                id: `apache.tomcat.end-of-life-${line}`,
                title,
                event: "end-of-life" as const,
                deadline: manual.deadline,
              },
              source: { title, url: manual.url },
            }
          : undefined;
      if (!evidence) continue;
      const key = `${name}:${line}:${evidence.claim.event}:${evidence.claim.deadline}`;
      const entry = lines.get(key) ?? { name, line, tags: [], ...evidence };
      entry.tags.push(tag);
      lines.set(key, entry);
    }
  }
  return [...lines.values()];
}

export function existingImageRules(entry: EndedTagLine, rules: readonly RegistryV2Rule[]): RegistryV2Rule[] {
  return rules.filter(
    (rule) =>
      rule.purl === `pkg:docker/library/${entry.name}` &&
      isComponentRule(rule) &&
      endedEvents.has(rule.event) &&
      entry.tags.some(({ tag }) => versContains(rule.vers, tag)),
  );
}

export function draftEndedImageLines(
  snapshot: ImageTagSnapshot,
  lines: readonly EndedTagLine[],
  existing: readonly RegistryV2Rule[],
) {
  const rules: DraftRule[] = [];
  const notes: string[] = [...snapshot.notes];
  for (const entry of lines) {
    const { name, line, tags, claim, source } = entry;
    const id = `container.${name}.tags-${line}`;
    const coverage = existingImageRules(entry, existing).filter((rule) => rule.id !== id);
    const uncovered = tags.filter(({ tag }) => !coverage.some((rule) => versContains(rule.vers, tag)));
    // Loose semver compares aliases like 8.0-apache and 8-apache as equal.
    const distinctTags = uncovered.filter(({ tag }) => !/^\d+\.0(?:\.0)?(?:-|$)/u.test(tag));
    if (distinctTags.length !== uncovered.length) {
      notes.push(
        `${name}:${line}: ${uncovered.length - distinctTags.length} tag spellings compare equal to a major-only alias and await exact tag matching.`,
      );
    }
    if (
      coverage.some(
        (rule) =>
          rule.event !== claim.event ||
          tags.some(({ tag }) => versContains(rule.vers, tag) && deadlineForVersion(rule, tag) !== claim.deadline),
      )
    ) {
      notes.push(
        `${name}:${line}: existing ${coverage.map(({ id }) => id).join(", ")} disagrees with ${claim.id} (${claim.event}, ${claim.deadline}); keep the reviewed rules.`,
      );
      continue;
    }
    if (!distinctTags.length) continue;
    if (lines.some((other) => other !== entry && other.name === name && other.line === line)) {
      notes.push(
        `${name}:${line}: product rules give multiple dates within the line; separate version evidence needs review.`,
      );
      continue;
    }
    const compare = versionScheme("semver").compare;
    const tagConstraints = distinctTags
      .map(({ tag }) => tag)
      .sort(compare)
      .filter((tag, index, list) => index === 0 || compare(list[index - 1]!, tag) !== 0);
    rules.push({
      id,
      ecosystem: "container",
      purl: `pkg:docker/library/${name}`,
      vers: normalizeVers(`vers:semver/${tagConstraints.join("|")}`),
      event: claim.event,
      deadline: claim.deadline,
      title: `${name} official image release line ${line} has ended`,
      summary: `The vendor marks the product release used by these tags as ${claim.event} on ${claim.deadline}. Docker Official Images declares the affected tags at the recorded commit.`,
      severity: "high",
      confidence: "likely",
      confidenceNote:
        "The vendor dates the release line and Docker maps the versioned tags. Historical declarations do not establish registry retention.",
      sources: [
        source,
        { title: `Docker Official Images library/${name}`, url: officialImageUrl(name, snapshot.commit) },
      ],
      "x-container-tags": {
        commit: snapshot.commit,
        productRule: claim.id,
        observedTags: distinctTags.map(({ tag }) => tag),
      },
    });
  }
  if (!rules.length)
    notes.push("No new dated release line matched the versioned tags in this official-images snapshot.");
  return { rules, notes };
}

export async function readContainerTagInputs() {
  const selection = JSON.parse(
    await readFile(new URL("tools/importers/selection/official-images-policy.json", root), "utf8"),
  ) as ImageSelection;
  const mappings = JSON.parse(await readFile(new URL("tools/importers/container-lines.json", root), "utf8")) as Record<
    string,
    ImageMapping
  >;
  const rules = (
    await Promise.all(
      [...new Set(["container", ...Object.values(mappings).map(({ registry }) => registry)])].map(async (registry) => {
        const document = JSON.parse(await readFile(new URL(`registry/${registry}.json`, root), "utf8")) as {
          rules: RegistryV2Rule[];
        };
        return document.rules;
      }),
    )
  ).flat();
  checkMappings(selection, mappings, rules);
  return { selection, mappings, rules };
}

/** Track tag assignments and linked claims even when they produce no eligible drafts. */
export function containerTagReviewState(
  snapshot: ImageTagSnapshot,
  mappings: Record<string, ImageMapping>,
  rules: readonly RegistryV2Rule[],
): string {
  const ids = new Set(Object.values(mappings).flatMap(({ ruleIds }) => ruleIds));
  const state = {
    images: snapshot.files.map(({ name, tags }) => ({ name, tags })),
    inventoryChanges: snapshot.notes,
    linkedRules: rules
      .filter(({ id }) => ids.has(id))
      .map((rule) => [rule.id, fingerprint(rule)] as const)
      .sort(([left], [right]) => left.localeCompare(right)),
  };
  return `Container tag review state: ${createHash("sha256").update(JSON.stringify(state)).digest("hex")}`;
}

async function archiveLiveDrafts(
  context: ImporterContext,
  drafts: ReturnType<typeof draftEndedImageLines>,
  productRules: readonly RegistryV2Rule[],
  commitDay: string,
) {
  if (!isIsoDate(commitDay)) throw new Error("Expected a valid Docker Official Images commit date.");
  const requested = new Set<string>();
  for (const draft of drafts.rules) {
    const [vendor, docker] = draft.sources;
    Object.assign(docker!, {
      archiveUrl: docker!.url.replace(`${repository}/blob`, raw),
      archivedAt: commitDay,
    });
    const url = vendor!.url;
    const archived = productRules
      .flatMap(({ sources }) => sources)
      .find((source) => source.url === url && hasArchiveReference(source.archiveUrl, source.archivedAt));
    if (archived) {
      Object.assign(vendor!, { archiveUrl: archived.archiveUrl, archivedAt: archived.archivedAt });
    } else if (!requested.has(url)) {
      requested.add(url);
      try {
        await context.fetchText(`https://web.archive.org/save/${new URL(url).href.split("#")[0]}`);
        drafts.notes.push(`Requested an archive for ${url}; a verified replay is still needed.`);
      } catch {
        drafts.notes.push(`Could not request an archive for ${url}; a verified replay is still needed.`);
      }
    }
  }
}

export const containerTagsImporter: Importer = {
  id: "container-tags",
  ecosystem: "container",
  description: "Dated vendor release lines with version-bearing tags in Docker Official Images",
  sources: [{ title: "Docker Official Images", url: repository }],
  async import(context) {
    const { selection, mappings, rules } = await readContainerTagInputs();
    const { sha, commit } = await fetchJson<{ sha: string; commit: { committer: { date: string } } }>(
      context,
      `${api}/commits/master`,
      { redirect: "same-origin" },
    );
    const snapshot = await collectImageTags(context, selection, sha);
    const drafts = draftEndedImageLines(snapshot, endedImageLines(snapshot, mappings, rules), rules);
    for (const url of new Set(drafts.rules.map(({ sources }) => sources[0]!.url))) await context.fetchText(url);
    await archiveLiveDrafts(context, drafts, rules, commit.committer.date.slice(0, 10));
    drafts.notes.unshift(
      containerTagReviewState(snapshot, mappings, rules),
      `Current tag declarations: ${repository}/tree/${snapshot.commit}/library`,
    );
    return drafts;
  },
};
