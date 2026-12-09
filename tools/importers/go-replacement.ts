import type { ReplacementItem } from "../../src/domain.js";
import { GO_VERSION, goModUrl, goModulePurl, isGoModule, latestUrl, moduleInfo } from "./go-mod.js";
import { fetchJson, ImporterError, type ImporterContext } from "./types.js";

export async function goReplacement(
  source: string,
  paragraph: string,
  context: ImporterContext,
): Promise<ReplacementItem | undefined> {
  const declared =
    /\b(moved\s+to|use|consider\s+using)\s+(?:the\s+)?["'`]?(?:https:\/\/pkg\.go\.dev\/)?([\w.~-]+(?:\/[\w.~-]+)+)/i.exec(
      paragraph,
    );
  if (!declared) return undefined;
  const moved = /^moved/i.test(declared[1]!);
  const rest = paragraph.slice(declared.index + declared[0].length);
  if (!moved && !/^["'`]?\s+(?:(?:module|package)\s+)?instead\b/i.test(rest)) return undefined;
  const target = declared[2]!.replace(/\.+$/, "");
  if (!isGoModule(target) || !target.includes("/") || target.toLowerCase() === source.toLowerCase()) return undefined;
  try {
    const { Version: version } = await fetchJson<{ Version?: unknown }>(context, latestUrl(target));
    if (typeof version !== "string" || !GO_VERSION.test(version)) return undefined;
    const info = moduleInfo(await context.fetchText(goModUrl(target, version), { accept: "text/plain" }));
    if (info?.module !== target || info.deprecated !== undefined) return undefined;
    return {
      purl: goModulePurl(target),
      name: target,
      kind: moved ? "successor" : "alternative",
    };
  } catch (error) {
    if (error instanceof ImporterError && /HTTP (?:404|410)$/.test(error.message)) return undefined;
    throw error;
  }
}
