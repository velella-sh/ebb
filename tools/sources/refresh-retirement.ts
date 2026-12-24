import { metric } from "../metrics/header.js";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { parsePurl } from "../../src/purl.js";
import { isIsoDate, type RegistryV2Rule } from "../../src/registry.js";
import { versContains } from "../../src/vers.js";
import { packageMetadataUrl } from "../importers/npm.js";
import type { Capture } from "../rule-checks/machine/claim.js";

export type Attempt = { day: string; withdrawal?: string };

/** Positive evidence of an npm withdrawal requires a complete package response. */
function withdrawnNpmClaim(rule: RegistryV2Rule, observation: Capture): boolean {
  if (
    rule.event !== "deprecated" ||
    rule.deadline ||
    rule.releaseLineDeadlines ||
    rule.sources.length !== 1 ||
    !rule.sources.some(({ url }) => url === observation.url) ||
    new URL(observation.finalUrl ?? observation.url).href !== new URL(observation.url).href
  )
    return false;
  const { type, name, namespace } = parsePurl(rule.purl);
  const pkg = namespace ? `${namespace}/${name}` : name;
  if (type !== "npm" || observation.url !== packageMetadataUrl(pkg)) return false;
  try {
    const doc = JSON.parse(observation.body);
    if (doc.name !== pkg || doc.deprecated || !doc.versions || !doc["dist-tags"]?.latest) return false;
    if (!doc.versions[doc["dist-tags"].latest]) return false;
    const matches = Object.entries(doc.versions).filter(([version]) => versContains(rule.vers, version));
    return (
      matches.length > 0 &&
      matches.every(([version, metadata]) => {
        const row = metadata as { name?: string; version?: string; deprecated?: unknown } | null;
        return row?.name === pkg && row.version === version && !row.deprecated;
      })
    );
  } catch {
    return false;
  }
}

const packagistUrl = (pkg: string) => `https://repo.packagist.org/p2/${pkg}.json`;

/** Packagist withdrew "abandoned" when no tagged release in its Composer metadata carries the flag. */
function withdrawnComposerClaim(rule: RegistryV2Rule, observation: Capture): boolean {
  if (rule.event !== "deprecated" || rule.deadline || rule.releaseLineDeadlines || rule.vers !== "vers:composer/*")
    return false;
  const { type, name, namespace } = parsePurl(rule.purl);
  const pkg = `${namespace}/${name}`;
  // Every cited source must be Packagist's own record of this flag, or other evidence could still hold it.
  const records = [packagistUrl(pkg), `https://packagist.org/packages/${pkg}`];
  if (
    type !== "composer" ||
    observation.url !== records[0] ||
    !rule.sources.some(({ url }) => url === observation.url) ||
    !rule.sources.every(({ url }) => records.includes(url)) ||
    new URL(observation.finalUrl ?? observation.url).href !== new URL(observation.url).href
  )
    return false;
  try {
    const releases = JSON.parse(observation.body).packages?.[pkg] as { abandoned?: unknown }[] | undefined;
    return !!releases?.length && releases.every((release) => !release.abandoned);
  } catch {
    return false;
  }
}

const withdrawnClaim = (rule: RegistryV2Rule, observation: Capture) =>
  withdrawnNpmClaim(rule, observation) || withdrawnComposerClaim(rule, observation);

export function withdrawalAttempt(
  rule: RegistryV2Rule,
  observation: Capture | undefined,
  prior: Attempt | undefined,
  day: string,
) {
  const withdrawal = observation && withdrawnClaim(rule, observation) ? observation.sha256 : undefined;
  const retired = !!withdrawal && prior?.withdrawal === withdrawal && prior.day < day;
  return { attempt: { day, ...(withdrawal ? { withdrawal } : {}) }, retired };
}

type Proof = Omit<Capture, "body"> & { ruleId: string; previousDay: string; kind?: "declaration" };

export async function storeWithdrawal(root: string, rule: RegistryV2Rule, previous: Attempt, capture: Capture) {
  const { body, ...meta } = capture;
  const proof: Proof = { ...meta, ruleId: rule.id, previousDay: previous.day };
  const path = join(root, "metrics/refresh/retirements");
  await mkdir(path, { recursive: true });
  const key = createHash("sha256").update(rule.id).digest("hex");
  await writeFile(join(path, `${key}.json`), `${JSON.stringify(metric(proof), null, 2)}\n`);
  await writeFile(join(path, `${capture.sha256}.gz`), gzipSync(body));
}

/** The recorded observation that a project's release no longer publishes a declaration. */
const declarationAbsence = (component: string, commit: string) =>
  `${JSON.stringify({ component, commit, declaration: "absent" })}\n`;

export async function storeDeclarationWithdrawal(
  root: string,
  rule: RegistryV2Rule,
  previous: Attempt,
  observation: { commit: string; day: string },
) {
  const body = declarationAbsence(rule.purl, observation.commit);
  const url = rule.sources[0]!.url;
  const capture = { url, sha256: createHash("sha256").update(body).digest("hex"), at: observation.day, body };
  const { body: _body, ...meta } = capture;
  const proof: Proof = { ...meta, ruleId: rule.id, previousDay: previous.day, kind: "declaration" };
  const path = join(root, "metrics/refresh/retirements");
  await mkdir(path, { recursive: true });
  const key = createHash("sha256").update(rule.id).digest("hex");
  await writeFile(join(path, `${key}.json`), `${JSON.stringify(metric(proof), null, 2)}\n`);
  await writeFile(join(path, `${capture.sha256}.gz`), gzipSync(body));
  return capture;
}

function declarationWithdrawn(rule: RegistryV2Rule, body: string) {
  try {
    const value = JSON.parse(body) as { component?: unknown; declaration?: unknown };
    return rule.provenance.importer === "declared" && value.component === rule.purl && value.declaration === "absent";
  } catch {
    return false;
  }
}

export async function verifiedRetirements(
  root: string,
  before: readonly RegistryV2Rule[],
  after: readonly RegistryV2Rule[],
) {
  const path = join(root, "metrics/refresh/retirements");
  const files = await readdir(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return [];
  });
  const retained = new Set(after.map(({ id }) => id));
  const removed = new Map(before.filter(({ id }) => !retained.has(id)).map((rule) => [rule.id, rule]));
  const verified = new Set<string>();
  for (const file of files.filter((entry) => entry.endsWith(".json"))) {
    const proof = JSON.parse(await readFile(join(path, file), "utf8")) as Proof;
    const rule = removed.get(proof.ruleId);
    if (
      !rule ||
      !isIsoDate(proof.at) ||
      !isIsoDate(proof.previousDay) ||
      proof.previousDay >= proof.at ||
      !/^[a-f0-9]{64}$/.test(proof.sha256)
    )
      continue;
    const body = gunzipSync(await readFile(join(path, `${proof.sha256}.gz`)), { maxOutputLength: 4_194_304 }).toString(
      "utf8",
    );
    const withdrawn =
      proof.kind === "declaration" ? declarationWithdrawn(rule, body) : withdrawnClaim(rule, { ...proof, body });
    if (createHash("sha256").update(body).digest("hex") === proof.sha256 && withdrawn) verified.add(rule.id);
  }
  return verified;
}
