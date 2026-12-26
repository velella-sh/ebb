import { isDeepStrictEqual } from "node:util";
import type { RegistryV2Rule } from "../../../src/registry.js";
import { sameClaim } from "../../importers/adopt.js";
import { jvmImageDrafts, jvmImagePolicies, jvmImageSource, type JvmImage } from "../../importers/jvm-images.js";
import { jvmPolicies, jvmPolicyDrafts, oracleJdkMigration, type JvmPolicy } from "../../importers/jvm-vendors.js";
import type { DraftRule } from "../../importers/types.js";
import { pageText } from "../../vendor-drift/content.js";
import type { Capture } from "./claim.js";

const draftsByCapture = new WeakMap<Capture, Map<string, DraftRule[]>>();

function drafts(policy: JvmPolicy, capture: Capture, today: string) {
  let parsed = draftsByCapture.get(capture);
  if (!parsed) draftsByCapture.set(capture, (parsed = new Map()));
  const key = `${policy}/${today}`;
  if (!parsed.has(key)) parsed.set(key, jvmPolicyDrafts(policy, capture.body, today));
  return parsed.get(key)!;
}

/** A series file of hibernate.org at one commit, which may declare the series status. */
const hibernateSeries =
  /^https:\/\/raw\.githubusercontent\.com\/hibernate\/hibernate\.org\/[a-f0-9]{40}\/_data\/projects\/orm\/releases\/(\d+)\.(\d+)\/series\.yml$/u;

/**
 * Accept only an end-of-life status that the file itself states. The site also derives the label for
 * series without one; that derivation is not read here. No date is stated, so the rule carries none.
 */
function hibernateClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  if (rule.purl !== "pkg:maven/hibernate/hibernate" || rule.event !== "end-of-life" || rule.deadline) return;
  for (const { url, archiveUrl } of rule.sources) {
    const line = hibernateSeries.exec(url);
    if (!line || archiveUrl !== url) continue;
    const [, major, minor] = line;
    const vers = `vers:maven/>=${major}.${minor}-alpha|<${major}.${Number(minor) + 1}-alpha`;
    if (rule.vers === vers && /^status: end-of-life\r?$/mu.test(captures.get(url)?.body ?? ""))
      return { location: url, date: false, authoritative: true };
  }
}

export function jvmClaim(
  rule: RegistryV2Rule,
  captures: ReadonlyMap<string, Capture>,
): { location: string; date: boolean; authoritative: boolean; reason?: never } | undefined {
  if (rule.id.startsWith("java.framework.hibernate.")) return hibernateClaim(rule, captures);
  const product = /^java\.jvm\.([a-z]+)\./u.exec(rule.id)?.[1];
  const image = /^container\.jvm\.([a-z-]+)\./u.exec(rule.id)?.[1];
  const mapping = image && Object.hasOwn(jvmImagePolicies, image) ? jvmImagePolicies[image as JvmImage] : undefined;
  const policy = (product ?? mapping?.policy) as JvmPolicy | undefined;
  if (!policy || !Object.hasOwn(jvmPolicies, policy)) return;

  const url = jvmPolicies[policy][2];
  const source = rule.sources.find((source) => source.url === url);
  const live = captures.get(url);
  const archive = source?.archiveUrl && captures.get(source.archiveUrl);
  if (!live || !archive) return;

  const from = (document: Capture) => drafts(policy, document, rule.provenance.observedAt);
  const supported = (rules: DraftRule[]) =>
    rules.some(
      (candidate) =>
        candidate.id === rule.id &&
        sameClaim(rule, candidate) &&
        candidate.endOfLifeMonth === rule.endOfLifeMonth &&
        isDeepStrictEqual(candidate["x-container-tags"], rule["x-container-tags"]),
    );
  if (mapping) {
    const commit = (rule["x-container-tags"] as { commit?: string } | undefined)?.commit;
    if (!commit || !/^[a-f0-9]{40}$/u.test(commit)) return;
    const library = jvmImageSource(image as JvmImage, commit);
    const pin = rule.sources.find((source) => source.url === library && source.archiveUrl === library);
    const definition = pin && captures.get(library);
    if (!definition) return;
    const imageRules = (document: Capture) =>
      jvmImageDrafts(image as JvmImage, commit, definition.body, from(document));
    if (!supported(imageRules(live)) || !supported(imageRules(archive))) return;
    return { location: `${archive.url} and ${library}`, date: true, authoritative: true };
  }
  if (!supported(from(live)) || !supported(from(archive))) return;
  return { location: archive.url, date: Boolean(rule.deadline), authoritative: true };
}

/** Oracle explicitly directs Java SE GraalVM users to a currently supported Oracle JDK. */
export function jvmSuccessor(
  rule: RegistryV2Rule,
  purl: string,
  vers: string | undefined,
  captures: ReadonlyMap<string, Capture>,
  today: string,
) {
  if (rule.purl !== jvmPolicies.graalvm[1] || purl !== jvmPolicies.oracle[1] || vers !== undefined) return false;
  const source = rule.sources.find(({ url }) => url === jvmPolicies.graalvm[2]);
  const live = source && captures.get(source.url);
  const archive = source?.archiveUrl && captures.get(source.archiveUrl);
  return (
    !!live &&
    !!archive &&
    [live, archive].every(
      (capture) =>
        pageText(capture.body).includes(oracleJdkMigration) &&
        drafts("oracle", capture, today).some(
          ({ event, deadline }) => event === "end-of-active-support" && deadline !== undefined && deadline > today,
        ),
    )
  );
}
