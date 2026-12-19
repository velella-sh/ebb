import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

type Kind = "shell command" | "library code" | "JSON output" | "workflow YAML" | "other";
type Marker = { type: "illustrative" | "output" | "network" | "exit"; detail: string };

export interface Block {
  file: string;
  line: number;
  language: string;
  terminal: boolean;
  kind: Kind;
  code: string;
  marker?: Marker;
}

function kindFor(language: string, code: string): Kind {
  if (/^(bash|sh|shell|zsh|console|terminal)$/.test(language) || (!language && /^\s*(?:\$ |ebb )/m.test(code))) {
    return "shell command";
  }
  if (/^(ts|typescript|js|javascript)$/.test(language)) return "library code";
  if (language === "json") return "JSON output";
  if (/^(yaml|yml)$/.test(language) && /^(?:on|jobs| *uses):/m.test(code)) return "workflow YAML";
  return "other";
}

export function parseBlocks(file: string, markdown: string): Block[] {
  const blocks: Block[] = [];
  const lines = markdown.split(/\r?\n/);
  let open: { index: number; fence: string; language: string; terminal: boolean } | undefined;

  for (const [index, line] of lines.entries()) {
    if (!open) {
      const match = /^ {0,3}(`{3,}|~{3,})\s*([^\s`~]+)?(?:\s.*)?$/.exec(line);
      if (match?.[1]) {
        open = { index, fence: match[1], language: (match[2] ?? "").toLowerCase(), terminal: false };
      } else if (/^\s*:::terminal(?:\s|$)/.test(line)) {
        open = { index, fence: ":::", language: "terminal", terminal: true };
      }
      continue;
    }

    const delimiter = line.trim();
    const fence = open.fence;
    const closed = open.terminal
      ? delimiter === fence
      : delimiter.startsWith(fence) && [...delimiter].every((char) => char === fence[0]);
    if (!closed) continue;

    const code = lines.slice(open.index + 1, index).join("\n");
    const marker = /^\s*<!-- example: (illustrative|output|network|exit) (\S(?:.*?\S)?) -->\s*$/.exec(
      lines[open.index - 1] ?? "",
    );
    blocks.push({
      file,
      line: open.index + 1,
      language: open.language,
      terminal: open.terminal,
      kind: kindFor(open.language, code),
      code,
      ...(marker?.[1] && marker[2] ? { marker: { type: marker[1] as Marker["type"], detail: marker[2] } } : {}),
    });
    open = undefined;
  }
  return blocks;
}

export function markdownFiles(root: string, dir = "docs"): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === ".mizzen" ? [] : markdownFiles(root, path);
      return entry.isFile() && entry.name.endsWith(".md") ? [path] : [];
    });
}

export function inventory(root: string, readmeOnly = false): Block[] {
  const files = readmeOnly ? ["README.md"] : ["README.md", ...markdownFiles(root)];
  return files.flatMap((file) => parseBlocks(file, readFileSync(join(root, file), "utf8")));
}

export function inventorySummary(blocks: readonly Block[]): string {
  const kinds = new Map<string, number>();
  const statuses = new Map<string, number>();
  for (const block of blocks) {
    kinds.set(block.kind, (kinds.get(block.kind) ?? 0) + 1);
    const status = block.marker?.type ?? "unmarked";
    statuses.set(status, (statuses.get(status) ?? 0) + 1);
  }
  const terminal = blocks.filter((block) => block.terminal).length;
  return [
    `${blocks.length - terminal} fenced blocks and ${terminal} terminal blocks in ${new Set(blocks.map((b) => b.file)).size} files`,
    "",
    "| Group | Name | Blocks |",
    "| --- | --- | ---: |",
    ...[...kinds].map(([key, count]) => `| Kind | ${key} | ${count} |`),
    ...[...statuses].map(([key, count]) => `| Status | ${key} | ${count} |`),
  ].join("\n");
}

if (import.meta.main) {
  const blocks = inventory(process.cwd());
  console.log("File\tLine\tLanguage\tKind\tStatus");
  for (const { file, line, language, kind, marker } of blocks) {
    console.log([file, line, language || "(plain)", kind, marker?.type ?? "unmarked"].join("\t"));
  }
  console.log(inventorySummary(blocks));
}
