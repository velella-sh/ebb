import { createHash } from "node:crypto";
import { isValidStrictSemver } from "../../src/vers/semver.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import type { ReplacementItem } from "../../src/domain.js";
import { successorGate } from "../rule-checks/machine/successor.js";
import { NPM_NAME, purlFor, registryUrl } from "./npm.js";
import { type ImporterContext } from "./types.js";

const packageToken = "([@a-z0-9][a-z0-9@._~/\\-]*)";
const ending = "(?=[\\s`'\".,;:!?)]|$)";
const quote = "[`'\"]?";
const successor = new RegExp(`\\b(?:renamed|moved) to ${quote}${packageToken}${ending}`, "iu");
const useInstead = new RegExp(`\\buse ${quote}${packageToken}${quote} instead\\b`, "iu");
const pleaseUse = new RegExp(`\\bplease use ${quote}${packageToken}${ending}`, "iu");
const upgradeCommand =
  /\bupgrade to [^:\r\n]+:\s*npm (?:i|install) ((?:@[a-z\d._~-]+\/)?[a-z\d._~-]+)(?=@latest\b|\s|$)/iu;
const ownTypes = new RegExp(`(?:^|\\s)${quote}${packageToken}${quote} provides its own type definitions\\b`, "iu");

export function replacementMention(
  message: string,
  original: string,
): { name: string; kind: ReplacementItem["kind"] } | undefined {
  const match = successor.exec(message);
  const mention =
    match?.[1] ??
    (original.toLowerCase().startsWith("@types/") ? ownTypes.exec(message)?.[1] : undefined) ??
    useInstead.exec(message)?.[1] ??
    pleaseUse.exec(message)?.[1] ??
    upgradeCommand.exec(message)?.[1];
  const target = mention?.replace(/\.$/u, "");
  if (!target || !NPM_NAME.test(target) || target.toLowerCase() === original.toLowerCase()) return undefined;
  // Platform features and generic English instructions can also parse as unscoped npm names.
  if (/^(?:a|an|node|npm|npx|native|platform|system|the|your|our|instead|https?)$/iu.test(target)) return undefined;
  return { name: target, kind: match ? "successor" : "alternative" };
}

export async function npmReplacement(
  context: ImporterContext,
  message: string,
  original: string,
): Promise<ReplacementItem | undefined> {
  const mention = replacementMention(message, original);
  if (!mention) return undefined;
  const url = registryUrl(mention.name);
  let body: string;
  let result: { name?: unknown; version?: unknown; deprecated?: unknown };
  try {
    body = await context.fetchText(url, { redirect: "error" });
    result = JSON.parse(body) as typeof result;
  } catch (error) {
    if (error instanceof Error && /HTTP 404\b/u.test(error.message)) return undefined;
    throw error;
  }
  if (
    typeof result.name !== "string" ||
    result.name.toLowerCase() !== mention.name.toLowerCase() ||
    typeof result.version !== "string" ||
    !isValidStrictSemver(result.version)
  )
    throw new Error(`Invalid npm replacement manifest at ${url}.`);
  const replacement = {
    purl: purlFor(result.name),
    name: result.name,
    kind: mention.kind,
    vers: `vers:npm/${result.version}`,
    note: message,
  };
  const draft = { purl: purlFor(original), replacements: [replacement] } as RegistryV2Rule;
  const capture = {
    url,
    body,
    sha256: createHash("sha256").update(body).digest("hex"),
    at: context.now.toISOString().slice(0, 10),
  };
  return successorGate(draft, new Map(), new Map([[url, capture]])).result === "pass" ? replacement : undefined;
}
