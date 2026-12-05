import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { buildPermalinkMap, escapeTableCell, extractMarkdownLinks, resolveInternalLink } from "./markdown.js";

interface NavGroup {
  title: string;
  children: { title: string; url: string }[];
}

export function readDocsNavigation(docsDir: string): NavGroup[] {
  return (parseYaml(readFileSync(join(docsDir, "_data/navigation.yml"), "utf8")) as { main: NavGroup[] }).main;
}

function headingText(line: string, level: number): string | undefined {
  return line.match(new RegExp("^" + "#".repeat(level) + "\\s+(.+?)\\s*#*$", "u"))?.[1];
}

function visibleLines(body: string): string[] {
  let fence: string | undefined;
  return body.split("\n").map((line) => {
    const marker = line.trimStart().match(/^(\x60{3,}|~{3,})/u)?.[0];
    if (marker && !fence) {
      fence = marker;
      return "";
    }
    if (fence) {
      if (marker && marker.startsWith(fence)) fence = undefined;
      return "";
    }
    return line;
  });
}

function pagePath(path: string, front: Record<string, unknown>): string | null {
  if (front.published === false || path.split("/").some((part) => part.startsWith("_"))) return null;
  if (typeof front.permalink === "string") return front.permalink;
  const route = path.replace(/\.md$/u, "").replace(/(?:^|\/)(?:README|index)$/u, "");
  return route ? "/" + route + "/" : "/";
}

interface Page {
  path: string;
  permalink: string | null;
  group: string | null;
  inbound: string[];
  words: number;
  generated: boolean;
  headings: string[];
  secondLevel: string[];
  seeAlso: Set<string>;
}

export function inventoryDocs(repoRoot: string): { pages: Page[]; candidates: string[] } {
  const docsDir = join(repoRoot, "docs");
  const groups = new Map(
    readDocsNavigation(docsDir).flatMap(({ title, children }) =>
      children.map(({ url }) => [url.split("#")[0], title] as const),
    ),
  );
  const pages = new Map<string, Page>();
  const bodies = new Map<string, string>();
  const markdownFiles = readdirSync(docsDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  for (const file of markdownFiles) {
    const source = readFileSync(file, "utf8");
    const matter = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/u);
    const front = (matter ? parseYaml(matter[1]!) : {}) as Record<string, unknown>;
    const path = relative(docsDir, file).replaceAll("\\", "/");
    const permalink = pagePath(path, front);
    const lines = visibleLines(source.slice(matter?.[0].length ?? 0));
    const content = lines.join("\n").trim();
    pages.set(file, {
      path,
      permalink,
      group: permalink ? (groups.get(permalink) ?? null) : null,
      inbound: [],
      words: content.match(/[\p{L}\p{N}]+/gu)?.length ?? 0,
      generated:
        path.startsWith("tide-report/") ||
        /<!--\s*(?:[^>\n]*generated|runtime-coverage:begin|actions-coverage:begin|coverage:begin|backtest:begin|accuracy-results:start)/iu.test(
          source,
        ),
      headings: lines.flatMap((line) => line.match(/^#{1,6}\s+(.+?)\s*#*$/u)?.[1] ?? []),
      secondLevel: lines.flatMap((line) => headingText(line, 2)?.trim().toLowerCase() ?? []),
      seeAlso: new Set(),
    });
    bodies.set(file, lines.join("\n"));
  }

  const permalinkMap = buildPermalinkMap(docsDir);
  for (const [file, page] of pages) {
    if (page.permalink) permalinkMap.set(page.permalink, file);
  }
  for (const [file, content] of bodies) {
    const from = pages.get(file)!;
    for (const link of extractMarkdownLinks(content, file)) {
      let url = link.url;
      if (!link.isInternal) {
        const site = "https://velella.sh/ebb/";
        if (!url.startsWith(site)) continue;
        url = "/" + url.slice(site.length);
      }
      const { targetPath } = resolveInternalLink({ ...link, url }, repoRoot, permalinkMap);
      if (!targetPath || targetPath === file) continue;
      const to = pages.get(targetPath);
      if (!to) continue;
      if (!to.inbound.includes(from.path)) to.inbound.push(from.path);
      if (/see also/iu.test(content.split("\n")[link.line - 1] ?? "")) from.seeAlso.add(to.path);
    }
  }

  const ordered = [...pages.values()].sort(
    (a, b) =>
      Number(a.group === null) - Number(b.group === null) ||
      (a.group ?? "").localeCompare(b.group ?? "") ||
      a.path.localeCompare(b.path),
  );
  const candidates: string[] = [];
  for (const [index, first] of ordered.entries()) {
    for (const second of ordered.slice(index + 1)) {
      const shared = [...new Set(first.secondLevel)].filter((heading) => second.secondLevel.includes(heading));
      if (shared.length >= 2 || (first.seeAlso.has(second.path) && second.seeAlso.has(first.path))) {
        candidates.push(
          first.path +
            " and " +
            second.path +
            (shared.length >= 2 ? " (" + shared.join(", ") + ")" : " (mutual see also)"),
        );
      }
    }
  }
  return { pages: ordered, candidates };
}

export function renderDocsInventory(inventory: ReturnType<typeof inventoryDocs>): string {
  const header = [
    "| Markdown path | Permalink | Navigation | Inbound pages | Words | Generated | Headings |",
    "| --- | --- | --- | --- | ---: | --- | --- |",
  ];
  const rows = inventory.pages.map((page) => {
    const cells = [
      page.path,
      page.permalink ?? "—",
      page.group ?? "—",
      page.inbound.join(", ") || "—",
      String(page.words),
      page.generated ? "yes" : "no",
      page.headings.join(", ") || "—",
    ];
    return "| " + cells.map(escapeTableCell).join(" | ") + " |";
  });
  return [...header, ...rows, "", "## Potential overlap", "", ...inventory.candidates.map((pair) => "- " + pair)].join(
    "\n",
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(renderDocsInventory(inventoryDocs(resolve(process.argv[2] ?? "."))));
}
