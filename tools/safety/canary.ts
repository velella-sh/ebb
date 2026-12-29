import { buildRegistries } from "../build/registry-shards.js";
import { execFileSync } from "node:child_process";
import { appendFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { check } from "../../src/check-core.js";
import { setDataLoader } from "../../src/data/load.js";
import { purlIdentity } from "../../src/purl.js";
import { registeredRuleAlias } from "../../src/purl-alias.js";
import { REGISTRY_V2_SCHEMA_VERSION, type RegistryV2Rule } from "../../src/registry.js";
import { caseMatcher, readCases, registryRules, type RuleCase } from "../rules/rule-cases.js";

import { passingPromotionTrail } from "../importers/promote.js";
import { readCalendars } from "../importers/managed-calendars.js";
import { managedCalendarEvidence } from "../rule-checks/machine/managed.js";
import { readGateEvidence } from "../rule-checks/machine/recording.js";
import { vendorFeeds } from "../rule-checks/machine/vendor-feed.js";
import { verifiedRetirements } from "../sources/refresh-retirement.js";

export interface CanaryQuery {
  purl: string;
  version: string;
}

function touchedPurls(before: RegistryV2Rule[], after: RegistryV2Rule[]): Set<string> {
  const old = new Map(before.map((rule) => [rule.id, rule]));
  const touched = new Set<string>();
  for (const rule of after) {
    const previous = old.get(rule.id);
    if (!isDeepStrictEqual(previous, rule)) {
      touched.add(purlIdentity(rule.purl));
      if (previous) touched.add(purlIdentity(previous.purl));
    }
    old.delete(rule.id);
  }
  for (const rule of old.values()) touched.add(purlIdentity(rule.purl));
  return touched;
}

function verdicts(rules: RegistryV2Rule[], sample: CanaryQuery[], date: string) {
  const registries = new Map<string, RegistryV2Rule[]>();
  const owners = new Map<string, Set<string>>();
  for (const rule of rules) {
    const registry = registries.get(rule.ecosystem) ?? [];
    registry.push(rule);
    registries.set(rule.ecosystem, registry);
    const identity = purlIdentity(rule.purl);
    const ecosystems = owners.get(identity) ?? new Set<string>();
    ecosystems.add(rule.ecosystem);
    owners.set(identity, ecosystems);
  }
  const readSync = (path: string) => {
    const ecosystem = path.replace(/^registry\//u, "").replace(/\.json$/u, "");
    return { schemaVersion: REGISTRY_V2_SCHEMA_VERSION, ecosystem, rules: registries.get(ecosystem) ?? [] };
  };
  setDataLoader({
    read: async (path) => readSync(path),
    readSync,
    registryOwners: (identity) => [...(owners.get(identity) ?? [])],
  });
  return sample.map(({ purl, version }) => {
    const { status, matches } = check(purl, version, date);
    return {
      status,
      matches: matches.map(({ ruleId, event, date, replacement, replacements }) => ({
        ruleId,
        event,
        date,
        replacement,
        replacements,
      })),
    };
  });
}

export function compareCanary(
  before: RegistryV2Rule[],
  after: RegistryV2Rule[],
  cases: RuleCase[],
  sample: CanaryQuery[],
  date: string,
  retired: ReadonlySet<string> = new Set(),
  recordedCases: readonly RuleCase[] = [],
  managed?: ReturnType<typeof managedCalendarEvidence>,
  // A release spans many pull requests: each reviewed its own case edits, so the tree's cases settle a difference.
  release = false,
) {
  const touched = touchedPurls(before, after);
  const matchBefore = caseMatcher(before);
  const matchAfter = caseMatcher(after);
  const previousIds = new Set(before.map(({ id }) => id));
  const scheduledAdditions = new Set(
    after
      .filter(
        (rule) =>
          !previousIds.has(rule.id) &&
          (((rule.event === "scheduled-end-of-life" || rule.event === "end-of-support") &&
            !!rule.provenance.importer &&
            vendorFeeds.has(rule.provenance.importer)) ||
            // A vendor date that has already passed, such as a newly covered release line.
            // Drupal's schedule is read by the dev-tools importer, and rolling policy dates by support-policies.
            (rule.event === "end-of-life" &&
              !!rule.deadline &&
              rule.deadline <= date &&
              !!rule.provenance.importer &&
              (vendorFeeds.has(rule.provenance.importer) ||
                ["dev-tools", "support-policies"].includes(rule.provenance.importer))) ||
            // The same for a hand-written rule, only when the vendor's page confirmed the passed date.
            // A source rule names one more removed API, so it adds a match to every later case of its component.
            ((rule.event === "end-of-life" ||
              rule.event === "end-of-support" ||
              (rule.event === "removed" && rule.usageScope === "source")) &&
              !!rule.deadline &&
              rule.deadline <= date &&
              rule.provenance.method === "manual" &&
              !rule.provenance.importer &&
              rule.confidence === "confirmed") ||
            // Decision 0015: a vendor that names only what it supports ends the other lines with no date.
            (rule.event === "end-of-support" &&
              rule.noDeadline?.reason === "vendor-states-no-date" &&
              rule.confidence === "confirmed") ||
            (rule.event === "deprecated" &&
              rule.provenance.importer === "managed-google-database" &&
              !!rule.deadline &&
              rule.deadline > date &&
              rule.confidence === "confirmed" &&
              managed?.claim(rule)?.date === true)) &&
          passingPromotionTrail(rule),
      )
      .map(({ id }) => id),
  );
  const caseKey = ({ purl, version, scope }: RuleCase) => JSON.stringify([purl, version, scope]);
  const recorded = new Map(recordedCases.map((item) => [caseKey(item), [...item.rules].sort()]));
  const caseChanges = cases.flatMap((item) => {
    const old = matchBefore(item);
    const next = matchAfter(item);
    const previous = old.filter((id) => !retired.has(id));
    if (isDeepStrictEqual(previous, next)) return [];
    const now = recorded.get(caseKey(item));
    if (release && (now === undefined || isDeepStrictEqual(now, next))) return [];
    // A verified, newly published or newly covered vendor date can add a match only when the
    // PR updates the affected case to record exactly that expected verdict.
    if (
      isDeepStrictEqual(recorded.get(caseKey(item)), next) &&
      isDeepStrictEqual(
        previous,
        next.filter((id) => !scheduledAdditions.has(id)),
      )
    )
      return [];
    return [{ query: item, before: old, after: next }];
  });
  const old = verdicts(before, sample, date);
  const next = verdicts(after, sample, date);
  const scanChanges = sample.flatMap((query, index) => {
    if (isDeepStrictEqual(old[index], next[index])) return [];
    const identity = purlIdentity(query.purl);
    return [
      {
        query,
        before: old[index],
        after: next[index],
        allowed: touched.has(identity) || touched.has(registeredRuleAlias(identity) ?? ""),
      },
    ];
  });
  return { caseChanges, scanChanges, passed: caseChanges.length === 0 && scanChanges.every(({ allowed }) => allowed) };
}

/** Promoted rules that would change the verdict of a reviewed case. They are held back one by one. */
export function caseBreakers(
  before: RegistryV2Rule[],
  after: RegistryV2Rule[],
  cases: RuleCase[],
  promoted: readonly string[],
): string[] {
  const matchBefore = caseMatcher(before);
  const matchAfter = caseMatcher(after);
  const ids = new Set(promoted);
  return [
    ...new Set(
      cases.flatMap((item) => {
        const old = matchBefore(item);
        return matchAfter(item).filter((id) => ids.has(id) && !old.includes(id));
      }),
    ),
  ];
}

// A release can span specification additions. Preserve every previous input and verdict.
export function preservesVectors(before: unknown, after: unknown) {
  if (isDeepStrictEqual(before, after)) return true;
  if (!Array.isArray(before) || !Array.isArray(after)) return false;
  return before.every(({ id, spec, ...rest }) => {
    if (typeof id !== "string") return false;
    const matches = after.filter((v) => v.id === id);
    if (matches.length !== 1) return false;
    const { id: nextId, spec: nextSpec, ...next } = matches[0];
    // The coverage field was added to the no-match contract in 0.2.4.
    if (
      rest.expected?.status === "ok" &&
      isDeepStrictEqual(rest.expected.matches, []) &&
      !Object.hasOwn(rest.expected, "coverage") &&
      next.expected?.coverage === "none"
    ) {
      rest.expected = { ...rest.expected, coverage: "none" };
    }
    // Announced in 0.2.4: a component with no rules now answers no-data instead of ok.
    if (rest.expected?.status === "ok" && rest.expected.coverage === "none" && next.expected?.status === "no-data") {
      rest.expected = { ...rest.expected, status: "no-data" };
    }
    // Announced in 0.3.2: a version older than the oldest finished line is unknown, not unmatched.
    if (
      rest.expected?.status === "no-match" &&
      next.expected?.status === "unknown" &&
      next.expected.reason === "before-oldest-line"
    ) {
      rest.expected = { ...rest.expected, status: "unknown", reason: "before-oldest-line" };
    }
    // Decision 0015: a line the vendor says nothing about is unknown, not unmatched.
    if (
      rest.expected?.status === "no-match" &&
      next.expected?.status === "unknown" &&
      next.expected.reason === "support-not-stated"
    ) {
      rest.expected = { ...rest.expected, status: "unknown", reason: "support-not-stated" };
    }
    return (
      nextId === id &&
      isDeepStrictEqual(rest, next) &&
      (isDeepStrictEqual(spec, nextSpec) ||
        (Array.isArray(spec) && Array.isArray(nextSpec) && spec.every((s) => nextSpec.includes(s))))
    );
  });
}
export async function checkCanary(ref: string, date: string, summaryPath?: string, bridge = false, release = false) {
  const temp = await mkdtemp(join(tmpdir(), "ebb-canary-"));
  try {
    const archive = join(temp, "base.tar");
    execFileSync("git", ["archive", "--output", archive, ref, "registry", "cases", "conformance/vectors"]);
    execFileSync("tar", ["-xf", archive, "-C", temp]);
    buildRegistries(temp);
    const [before, after, cases, sample, recordedCases] = await Promise.all([
      registryRules(temp),
      registryRules(process.cwd()),
      readCases(temp),
      readFile("tools/repo-scan/canary-sample.json", "utf8").then((raw) => JSON.parse(raw) as CanaryQuery[]),
      readCases(process.cwd()),
    ]);
    // Verify additions to existing Cloud SQL verdicts against the archived deprecation column.
    const existing = new Set(before.map((rule) => rule.id));
    const needsCalendar = after.some(
      (rule) =>
        !existing.has(rule.id) && rule.provenance.importer === "managed-google-database" && rule.event === "deprecated",
    );
    const managed = needsCalendar
      ? managedCalendarEvidence(
          await readCalendars(),
          new Map((await readGateEvidence(".")).captures.map((capture) => [capture.url, capture])),
        )
      : undefined;
    const result = compareCanary(
      before,
      after,
      [...cases.values()].flat(),
      sample,
      date,
      await verifiedRetirements(process.cwd(), before, after),
      [...recordedCases.values()].flat(),
      managed,
      release,
    );
    const details = JSON.stringify({ cases: result.caseChanges, repoScan: result.scanChanges }, null, 2);
    const report = `### Registry canary\n\n${cases.size} case files and ${sample.length} pinned scan findings.\n\n~~~json\n${details}\n~~~\n`;
    if (summaryPath) await appendFile(summaryPath, `\n${report}`);
    process.stdout.write(report);

    // Evidence and optional rule fields may add their own exercised vector files and update
    // derived confidence expectations. Other vectors still pin the verdict.
    const vectors = "conformance/vectors";
    const baseVectors = (await readdir(join(temp, vectors))).sort();
    const candidateVectors = (await readdir(vectors)).sort();
    const knownVectors = candidateVectors.filter(
      (name) =>
        !["evidence.json", "extension-fields.json", "unmaintained.json", "lifecycle-consequences.json"].includes(
          name,
        ) || baseVectors.includes(name),
    );
    const readVector = async (path: string, name: string) => {
      const raw = await readFile(join(path, vectors, name), "utf8");
      const parsed = JSON.parse(raw, (key, value) =>
        name === "requirements.json" && key === "derivedConfidence" && typeof value === "string" ? "<level>" : value,
      ) as unknown;
      // The canonical-identity switch adds one alias vector per migrated identity; existing vectors stay pinned.
      return name === "aliases.json" && Array.isArray(parsed)
        ? parsed.filter((vector: { id?: string }) => !vector.id?.startsWith("legacy-key-alias-"))
        : parsed;
    };
    // Across a release the specification may have gained vectors, so only the earlier ones must still hold.
    const additive = bridge || release;
    const vectorsUnchanged =
      (additive
        ? baseVectors.every((name) => candidateVectors.includes(name))
        : isDeepStrictEqual(knownVectors, baseVectors)) &&
      (
        await Promise.all(
          baseVectors.map(async (name) =>
            (additive ? preservesVectors : isDeepStrictEqual)(
              await readVector(temp, name),
              await readVector(process.cwd(), name),
            ),
          ),
        )
      ).every(Boolean);
    if (!vectorsUnchanged) {
      const message = "Existing conformance verdict vectors changed alongside registry data.\n";
      if (summaryPath) await appendFile(summaryPath, message);
      process.stderr.write(message);
    }
    const supplemental = [
      "compat/vectors.test.js",
      "image-variants/vectors.test.js",
      "predict/vectors.test.js",
      "purl-alias/aliases.test.js",
      "static-api.test.js",
      "spec/requirements.test.js",
      "upgrade-rules/vectors.test.js",
    ].map((file) => join("dist/tests", file));
    const tests = (await readdir("dist/tests/conformance"))
      .filter((name) => name.endsWith(".test.js"))
      .map((name) => join("dist/tests/conformance", name));
    execFileSync(process.execPath, ["--test", ...tests, ...supplemental], { stdio: "inherit" });
    return result.passed && vectorsUnchanged;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [ref = "HEAD", date = new Date().toISOString().slice(0, 10)] = process.argv.slice(2);
  if (!(await checkCanary(ref, date, process.env.GITHUB_STEP_SUMMARY))) process.exitCode = 1;
}
