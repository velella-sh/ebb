import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

type Role = "consumer" | "process" | "producer";
type Keyword = "MUST" | "MUST NOT" | "SHOULD" | "SHOULD NOT";

interface NormativeSentence {
  readonly text: string;
  readonly keywords: Keyword[];
  readonly roles: Role[];
}

interface Requirement {
  readonly id: string;
  readonly chapter: string;
  readonly roles: Role[];
  readonly sentences: NormativeSentence[];
  readonly vectors: { file: string; id: string }[];
  readonly tests: string[];
  readonly process?: { check: string; reason: string };
}

const heading = /^(#{1,6})\s+(?:(ELF-[A-Z]+-\d{2})\s*$|.*)/u;
const keyword = /\b(?:MUST NOT|MUST|SHOULD NOT|SHOULD)\b/gu;
const standalonePages = new Set(["CHANGELOG.md", "conformance-claims.md", "schemas.md"]);
const processChecks = {
  "ELF-SCOPE-02": {
    check: "the specification has an unversioned canonical address and a dated changelog",
    reason: "This names the public format and its publication history. It is not a wire document assertion.",
  },
  "ELF-VERSION-01": {
    check: "the specification has an unversioned canonical address and a dated changelog",
    reason: "The published specification address and chronology are checked in CI.",
  },
  "ELF-VERSION-02": {
    check: "Schema compatibility",
    reason: "CI compares schemas against the previous release to detect incompatible wire changes.",
  },
  "ELF-VERSION-03": {
    check: "Schema compatibility",
    reason: "CI checks that a breaking change has a matching deprecation record.",
  },
  "ELF-VERSION-05": {
    check: "Schema compatibility",
    reason: "The comparator classifies the change and the gate requires semantic review for unknown cases.",
  },
} satisfies Record<string, Requirement["process"]>;

const fallbackRoles: Record<string, Role> = {
  "ELF-COMPONENT-01": "consumer",
  "ELF-COMPONENT-04": "consumer",
  "ELF-DECLARATION-05": "consumer",
  "ELF-DIST-02": "consumer",
  "ELF-DIST-03": "consumer",
  "ELF-DIST-04": "consumer",
  "ELF-EVENT-03": "consumer",
  "ELF-EVIDENCE-03": "consumer",
};

function maskMarkup(text: string): string {
  return text.replace(/\x60[^\x60]*\x60|\]\([^\n)]*\)/gu, (markup) => "x".repeat(markup.length));
}

function rolesFor(id: string, subject: string): Role[] {
  if (Object.hasOwn(processChecks, id) || /\b(?:release CI|producer of the specification)\b/iu.test(subject)) {
    return ["process"];
  }
  const roles: Role[] = [];
  if (/\b(?:consumers?|readers?|enricher)\b/iu.test(subject)) roles.push("consumer");
  if (/\b(?:producers?|maintainers?)\b/iu.test(subject)) roles.push("producer");
  if (roles.length > 0) return roles;
  return [fallbackRoles[id] ?? (/^ELF-(?:MATCH|PREDICT|SBOM)-/u.test(id) ? "consumer" : "producer")];
}

function sentencesIn(paragraph: string, id: string): NormativeSentence[] {
  const ordinary = maskMarkup(paragraph);
  const ends = [...ordinary.matchAll(/[.!?](?=\s+|$)/gu)].map(({ index }) => index + 1);
  const sentences: NormativeSentence[] = [];
  let start = 0;
  for (const end of [...ends, paragraph.length]) {
    const body = ordinary.slice(start, end);
    const keywords = [...body.matchAll(keyword)];
    if (keywords.length > 0) {
      const subject = body.slice(0, keywords[0]!.index);
      const inherited = /^\s*It\b/u.test(subject) ? sentences.at(-1)?.roles : undefined;
      sentences.push({
        text: paragraph.slice(start, end).trim(),
        keywords: keywords.map(([word]) => word as Keyword),
        roles: inherited ?? rolesFor(id, subject),
      });
    }
    start = end;
  }
  return sentences;
}

function readChapter(chapter: string, content: string): Requirement[] {
  const rows = new Map<string, NormativeSentence[]>();
  const lines = content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/u, "").split(/\r?\n/u);
  const paragraph: string[] = [];
  let id = "unlabelled";
  let anchorLevel = 0;
  let fence: string | undefined;
  const flush = () => {
    const sentences = sentencesIn(paragraph.join(" "), id);
    paragraph.length = 0;
    if (sentences.length === 0) return;
    if (!rows.has(id)) rows.set(id, []);
    rows.get(id)!.push(...sentences);
  };

  for (const line of lines) {
    const delimiter = /^\s*(`{3,}|~{3,})/u.exec(line)?.[1];
    if (delimiter) {
      if (!fence) flush();
      fence = fence ? (delimiter.startsWith(fence) ? undefined : fence) : delimiter;
      continue;
    }
    if (fence) continue;
    const title = heading.exec(line);
    if (title) {
      flush();
      const depth = title[1]!.length;
      const requirementId = title[2];
      if (requirementId) {
        if (rows.has(requirementId)) throw new Error(`${chapter}: duplicate requirement ${requirementId}`);
        id = requirementId;
        anchorLevel = depth;
        rows.set(id, []);
      } else if (depth <= anchorLevel) {
        id = "unlabelled";
      }
    } else if (!line.trim() || /^\s*\|/u.test(line)) {
      flush();
      // Keep table rows separate so table cell boundaries cannot join prose sentences.
      if (line.trim()) paragraph.push(line.trim());
      flush();
    } else {
      paragraph.push(line.trim());
    }
  }
  flush();

  return [...rows].map(([id, sentences]) => {
    const process = processChecks[id as keyof typeof processChecks];
    return {
      id,
      chapter,
      roles: [...new Set(sentences.length ? sentences.flatMap(({ roles }) => roles) : rolesFor(id, ""))].sort(),
      sentences,
      vectors: [],
      tests: [],
      ...(process ? { process } : {}),
    };
  });
}

function collectFiles(directory: string, suffix: string): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(suffix))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

export function requirementMap(root = ".") {
  const chapterDirectory = join(root, "docs/spec");
  const requirements = readdirSync(chapterDirectory)
    .filter((name) => name.endsWith(".md") && !standalonePages.has(name))
    .sort()
    .flatMap((name) => readChapter(name, readFileSync(join(chapterDirectory, name), "utf8")));
  const byId = new Map<string, Requirement>();
  for (const row of requirements) {
    if (row.id === "unlabelled") continue;
    if (byId.has(row.id)) throw new Error(`Duplicate requirement ${row.id}`);
    byId.set(row.id, row);
  }

  for (const file of collectFiles(join(root, "conformance/vectors"), ".json")) {
    const suite = JSON.parse(readFileSync(file, "utf8")) as unknown;
    const vectors: unknown = Array.isArray(suite) ? suite : (suite as { vectors?: unknown })?.vectors;
    if (!Array.isArray(vectors)) continue;
    for (const { id, spec } of vectors as { id?: string; spec?: string[] }[]) {
      if (id === undefined) continue;
      for (const requirementId of spec ?? []) {
        const requirement = byId.get(requirementId);
        if (!requirement) throw new Error(`${file}: ${id} cites unknown requirement ${requirementId}`);
        requirement.vectors.push({ file: relative(root, file).split(sep).join("/"), id });
      }
    }
  }
  for (const file of collectFiles(join(root, "tests"), ".test.ts")) {
    const ids = new Set(readFileSync(file, "utf8").match(/\bELF-[A-Z]+-\d{2}\b/gu));
    for (const id of ids) byId.get(id)?.tests.push(relative(root, file).split(sep).join("/"));
  }

  requirements.sort((left, right) => left.id.localeCompare(right.id) || left.chapter.localeCompare(right.chapter));
  return {
    requirements,
    totals: {
      ids: byId.size,
      keywords: requirements.flatMap(({ sentences }) => sentences.flatMap(({ keywords }) => keywords)).length,
      idsWithoutVectors: requirements.filter(({ id, vectors }) => id !== "unlabelled" && vectors.length === 0).length,
    },
  };
}

export function uncoveredRequirements({ requirements }: ReturnType<typeof requirementMap>): string[] {
  return requirements
    .filter(
      ({ id, roles, vectors, process }) =>
        id === "unlabelled" ||
        (roles.some((role) => role !== "process") && vectors.length === 0) ||
        (roles.includes("process") && (!process?.check.trim() || !process.reason.trim())),
    )
    .map(({ chapter, id }) => `${chapter}: ${id}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync("conformance/requirements.json", JSON.stringify(requirementMap(), null, 2) + "\n");
}
