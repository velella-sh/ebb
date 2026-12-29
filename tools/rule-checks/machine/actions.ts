/** GitHub Actions claims: a retired Node.js runtime in a tagged manifest, or the owner's archive flag. */
import { parse as parseYaml } from "yaml";
import { parsePurl } from "../../../src/purl.js";
import type { RegistryV2Rule } from "../../../src/registry.js";
import { parseVers, versContains } from "../../../src/vers.js";
import { RETIRED_RUNTIMES } from "../../importers/github-actions.js";
import type { Capture } from "./claim.js";

type Captures = ReadonlyMap<string, Capture>;
type Claim = { location: string; date: boolean; authoritative: true };

const actionOf = (purl: string) => (purl.startsWith("pkg:github/") ? purl.slice("pkg:github/".length) : undefined);
const API = "https://api.github.com/repos/";

function repository(action: string, captures: Captures) {
  try {
    const found = JSON.parse(captures.get(API + action)?.body ?? "null") as {
      full_name?: unknown;
      archived?: unknown;
    } | null;
    return typeof found?.full_name === "string" && found.full_name.toLowerCase() === action ? found : undefined;
  } catch {
    return undefined;
  }
}

/** `v4` is a moving major tag: a release on the 4 line, but not proof of what 4.0.0 ran on. */
function tagged(url: string, action: string) {
  const match = /^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/v?(\d+(?:\.\d+){0,2})\/.*action\.ya?ml$/u.exec(
    url,
  );
  if (match?.[1]?.toLowerCase() !== action) return;
  const parts = match[2]!.split(".");
  return { version: [...parts, "0", "0"].slice(0, 3).join("."), exact: parts.length === 3 };
}

/** `runs.using` of every manifest of `action` that the rule cites, keyed by the tag's version. */
function manifests(rule: RegistryV2Rule, action: string, captures: Captures) {
  return rule.sources.flatMap(({ url }) => {
    const tag = tagged(url, action);
    const body = tag && captures.get(url)?.body;
    if (!body) return [];
    try {
      const using = (parseYaml(body) as { runs?: { using?: unknown } } | null)?.runs?.using;
      return typeof using === "string" ? [{ ...tag, using: using.toLowerCase(), url }] : [];
    } catch {
      return [];
    }
  });
}

function states(body: string, iso: string) {
  const [year, month, day] = iso.split("-").map(Number) as [number, number, number];
  const name = new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    month: "long",
    timeZone: "UTC",
  });
  const text = body.replace(/<[^>]+>/gu, " ").replace(/\s+/gu, " ");
  const ordinal = `${day}(?:st|nd|rd|th)?`;
  return new RegExp(`\\b(?:${name} ${ordinal},? ${year}|${ordinal} (?:of )?${name},? ${year})`, "u").test(text);
}

function runtimeClaim(rule: RegistryV2Rule, action: string, captures: Captures): Claim | undefined {
  if (rule.event !== "end-of-support" || !rule.deadline) return;
  const [runtime, retired] = Object.entries(RETIRED_RUNTIMES).find(([, entry]) => entry.date === rule.deadline) ?? [];
  if (!runtime || !retired) return;
  const post = rule.sources.find((source) => source.url === retired.source.url);
  const page = post && captures.get(post.archiveUrl ?? post.url);
  if (!page || !new RegExp(`node(?:\\.js)? ?${runtime.slice(4)}\\b`, "iu").test(page.body)) return;
  const range = parseVers(rule.vers);
  if (range.all) return;
  const found = manifests(rule, action, captures);
  const inside = found.filter(({ version }) => versContains(range, version));
  // Every boundary needs its own manifest: on the runtime if the range includes it, off it if not.
  const bounded = range.constraints.every(({ comparator, version }) => {
    const at = found.filter((manifest) => manifest.exact && manifest.version === version);
    const included = comparator === "=" || comparator === ">=" || comparator === "<=";
    return at.length > 0 && at.every((manifest) => (manifest.using === runtime) === included);
  });
  // A listed major tag needs its own manifest on the runtime: `@v2` may run something else than 2.x releases.
  const { majorTags = [] } = (rule["x-github-actions"] ?? {}) as { majorTags?: number[] };
  const tags = majorTags.map((major) =>
    found.find((manifest) => manifest.using === runtime && manifest.url.split("/")[5] === `v${major}`),
  );
  if (!inside.length || !inside.every(({ using }) => using === runtime) || !bounded || tags.includes(undefined)) return;
  return {
    location: [
      `${page.url}: ${runtime}`,
      ...[...new Set([...inside, ...tags])].map((manifest) => `${manifest!.url}: ${manifest!.using}`),
    ].join("\n"),
    date: states(page.body, rule.deadline),
    authoritative: true,
  };
}

function archiveClaim(rule: RegistryV2Rule, action: string, captures: Captures): Claim | undefined {
  if (rule.event !== "end-of-life" || rule.vers !== "vers:semver/*" || rule.deadline) return;
  if (!rule.sources.some(({ url }) => url === API + action) || repository(action, captures)?.archived !== true) return;
  return { location: `${API}${action}#/archived`, date: false, authoritative: true };
}

export function actionClaim(rule: RegistryV2Rule, captures: Captures): Claim | undefined {
  const action = rule.ecosystem === "github-actions" ? actionOf(rule.purl) : undefined;
  if (!action) return;
  return archiveClaim(rule, action, captures) ?? runtimeClaim(rule, action, captures);
}

/** An upgrade is live when its first release runs on a kept runtime; another Action, when it is not archived. */
export function actionSuccessor(rule: RegistryV2Rule, purl: string, range: string | undefined, captures: Captures) {
  const action = rule.ecosystem === "github-actions" ? actionOf(parsePurl(purl).namespace ? purl : "") : undefined;
  if (!action) return false;
  if (!range) return purl !== rule.purl && repository(action, captures)?.archived === false;
  const first = parseVers(range).constraints.find(({ comparator }) => comparator === ">=")?.version;
  const found = manifests(rule, action, captures).filter(({ version, exact }) => exact && version === first);
  return found.length > 0 && found.every(({ using }) => !Object.hasOwn(RETIRED_RUNTIMES, using));
}
