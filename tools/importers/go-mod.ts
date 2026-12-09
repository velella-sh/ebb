import { formatPurl } from "../../src/purl.js";

export const GO_PROXY = "https://proxy.golang.org";
const MODULE = /^[a-z0-9][a-z0-9.-]*\.[a-z0-9.-]+(?:\/[A-Za-z0-9._~-]+)*$/;
export const GO_VERSION =
  /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+incompatible)?$/;

export function isGoModule(module: string): boolean {
  return MODULE.test(module) && module.split("/").every((part) => part !== "." && part !== "..");
}

function proxyEscape(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => `!${letter.toLowerCase()}`);
}

export const latestUrl = (module: string) => `${GO_PROXY}/${proxyEscape(module)}/@latest`;
export const goModUrl = (module: string, version: string) =>
  `${GO_PROXY}/${proxyEscape(module)}/@v/${proxyEscape(version)}.mod`;

export function goModulePurl(module: string): string {
  const slash = module.lastIndexOf("/");
  if (slash < 0) throw new Error(`Module cannot be expressed as a golang PURL: ${module}`);
  return formatPurl({ type: "golang", namespace: module.slice(0, slash), name: module.slice(slash + 1) });
}

export function goModLines(text: string): string[] {
  return text.replace(/\r\n?/g, "\n").split("\n");
}

/** Comments immediately preceding a directive and its inline comment are attached to it. */
export function directiveComment(lines: readonly string[], index: number, inline?: string): string {
  const before = [];
  for (let cursor = index - 1; cursor >= 0; cursor--) {
    const comment = lines[cursor]?.match(/^\s*\/\/(.*)$/);
    if (!comment) break;
    before.push(comment[1]!.trim());
  }
  before.reverse();
  if (inline !== undefined) before.push(inline.trim());
  return before.join("\n");
}

export function moduleInfo(text: string): { module: string; deprecated?: string } | undefined {
  const lines = goModLines(text);
  for (const [index, line] of lines.entries()) {
    const directive = /^\s*module\s+(?:"([^"\\]+)"|([^\s"]+?))\s*(?:\/\/(.*))?$/.exec(line);
    if (!directive) continue;
    const module = directive[1] ?? directive[2]!;
    if (!isGoModule(module)) return undefined;
    const message = directiveComment(lines, index, directive[3])
      .split(/\n\s*\n/)
      .find((paragraph) => paragraph.startsWith("Deprecated:"))
      ?.slice("Deprecated:".length)
      .replace(/\s+/g, " ")
      .trim();
    return { module, ...(message && { deprecated: message }) };
  }
  return undefined;
}

/** Reads the require directives of a root manifest. Replace and exclude do not add requirements. */
export function requiredGoModules(text: string, includeIndirect = true): string[] {
  const modules = new Set<string>();
  let block = false;
  for (const line of goModLines(text)) {
    const [code, comment] = line.split("//", 2);
    if (!includeIndirect && comment?.trim() === "indirect") continue;
    const statement = code!.trim();
    if (/^require\s*\($/.test(statement)) {
      block = true;
      continue;
    }
    if (statement === ")") {
      block = false;
      continue;
    }
    const match = (block ? /^(?:"([^"\\]+)"|(\S+))\s+(\S+)$/ : /^require\s+(?:"([^"\\]+)"|(\S+))\s+(\S+)$/).exec(
      statement,
    );
    if (!match) continue;
    const module = match[1] ?? match[2]!;
    if (isGoModule(module) && GO_VERSION.test(match[3]!)) modules.add(module);
  }
  return [...modules];
}
