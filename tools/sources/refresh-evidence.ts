import { writeRegistry } from "../build/registry-shards.js";
import { gateConfidence } from "../../src/confidence.js";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { replayTimestamp } from "./archive-reference.js";
import { HostRateLimiter, fetchObservation, isBotChallenge, loadRegistries } from "./check-sources.js";
import { renderPromotion } from "../importers/promote.js";
import { gateVersion } from "../rule-checks/gates.js";
import { recordMachineTrail } from "../rule-checks/machine/backfill.js";
import { matchingClaimReferences, type Capture } from "../rule-checks/machine/claim.js";
import { readGateEvidence, saveGateEvidence } from "../rule-checks/machine/recording.js";
import { machineGates } from "../rule-checks/machine/run.js";
import type { RegistryV2Rule } from "../../src/registry.js";

export function captureBody(url: string, body: string, at: string, finalUrl = url): Capture {
  return { url, body, at, finalUrl, sha256: createHash("sha256").update(body).digest("hex") };
}

export function evidenceReader(today: string, fetchFn: typeof fetch = fetch) {
  const cache = new Map<string, Promise<Capture | undefined>>();
  const limiter = new HostRateLimiter(2);
  const fetchEvidence: typeof fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin !== "https://pypi.org" || !/^\/simple\/[^/]+\/$/u.test(url.pathname)) return fetchFn(input, init);
    const headers = new Headers(init?.headers);
    headers.set("Accept", "application/vnd.pypi.simple.v1+json");
    return fetchFn(input, { ...init, headers });
  };
  return (url: string) => {
    const current = cache.get(url);
    if (current) return current;
    const pending = (async () => {
      if (!url.startsWith("https://")) return;
      const release = await limiter.acquire(url);
      try {
        const timestamp = replayTimestamp(url);
        const request = timestamp ? url.replace(/(\/web\/\d{14})(?:[a-z]{2}_)?\//, "$1id_/") : url;
        const observation = await fetchObservation(
          request,
          12_000,
          1,
          undefined,
          true,
          undefined,
          fetchEvidence,
          4_194_304,
        );
        if (timestamp && observation.finalUrl !== request) return;
        if (observation.status !== 200 || isBotChallenge(observation) || !observation.contentSnippet) return;
        return captureBody(url, observation.contentSnippet, today, observation.finalUrl ?? url);
      } finally {
        release();
      }
    })();
    cache.set(url, pending);
    return pending;
  };
}

/** Show the live body under each archive address: publisher parsers only read a cited archive. */
export function liveUnderArchives(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  const current = new Map(captures);
  for (const { url, archiveUrl } of rule.sources) {
    const live = captures.get(url);
    if (!archiveUrl) continue;
    if (live) current.set(archiveUrl, { ...live, url: archiveUrl, finalUrl: archiveUrl });
    else current.delete(archiveUrl);
  }
  return current;
}

export async function verifyRefresh(
  root: string,
  candidates: readonly RegistryV2Rule[],
  today: string,
  observed: ReadonlyMap<string, Capture>,
  write = true,
) {
  const registries = await loadRegistries(join(root, "registry"));
  const rules = registries.flatMap(({ registry }) => registry.rules);
  const original = await readGateEvidence(root);
  const captures = new Map(original.captures.map((entry) => [entry.url, entry]));
  for (const [url, entry] of observed) captures.set(url, entry);
  const claims = { ...original.claims };
  const replacements = new Map(candidates.map((rule) => [rule.id, rule]));
  for (const rule of candidates) {
    const references = matchingClaimReferences(rule, captures);
    if (references.length) claims[rule.id] = references;
    else delete claims[rule.id];
  }
  const evaluate = await machineGates(
    root,
    rules.map((rule) => replacements.get(rule.id) ?? rule),
    today,
    {
      captures: [...captures.values()],
      claims,
    },
  );
  const gates = Object.fromEntries(candidates.map((rule) => [rule.id, evaluate(rule, true)]));
  const failed = Object.values(gates).some((entries) =>
    entries.some(({ entry }) => entry.tool === gateVersion && entry.result !== "pass"),
  );
  if (failed || !write || !candidates.length) return { passed: !failed, gates };
  for (const rule of candidates) {
    recordMachineTrail(
      rule,
      gates[rule.id]!.map(({ entry }) => entry),
      today,
      true,
    );
    const confidence = gateConfidence(rule)!;
    if (rule.confidence !== confidence) delete rule.confidenceNote;
    rule.confidence = confidence;
  }
  await saveGateEvidence(root, { captures: [...captures.values()], claims });
  for (const { name, registry } of registries) {
    const ids = registry.rules.filter(({ id }) => replacements.has(id)).map(({ id }) => id);
    if (!ids.length) continue;
    const path = join(root, "registry", `${name}.json`);
    registry.rules = registry.rules.map((rule) => replacements.get(rule.id) ?? rule);
    const originalText = await readFile(path, "utf8");
    writeRegistry(path, renderPromotion(originalText, registry, ids));
  }
  return { passed: true, gates };
}
