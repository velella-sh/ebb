import { genericPolicyError } from "../../purl/generic-policy.js";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { purlIdentity } from "../../../src/purl.js";
import { isIsoDate, type RegistryV2Rule } from "../../../src/registry.js";
import { parseVers, validateVersVersions, versContains, type VersRange } from "../../../src/vers.js";
import { hasArchiveReference, matchesCaptureSource, replayTimestamp } from "../../sources/archive-reference.js";
import { type Calendar } from "../../importers/managed-calendars.js";
import { compareClaims } from "../../importers/disagreements.js";
import { componentRangeKey } from "../../importers/diff.js";
import { packageMetadataUrl } from "../../importers/npm.js";
import { auditGenericPurls, readRepositoryReviews } from "../../purl/purl-audit.js";
import { caseMatcher, readCases, type RuleCase } from "../../rules/rule-cases.js";
import { evaluateJsonPointer } from "../../sources/check-sources.js";
import type { Locators } from "../../vendor-drift/locator.js";
import { authorityTool, gateVersion, requiredGates, type GateEntry } from "../gates.js";
import { isPinnedDeclaration, registryClaim, ruleKind, type Capture } from "./claim.js";
import { readGateDrafts } from "./drafts.js";
import { readGateEvidence, type GateEvidence } from "./recording.js";
import { jvmClaim, jvmSuccessor } from "./jvm.js";
import { managedCalendarEvidence } from "./managed.js";
import { successorGate } from "./successor.js";
import { actionSuccessor } from "./actions.js";
import { documentedModelSuccessor, vendorArchiveMatches } from "./vendor-feed.js";
import { documentedVendorPhases, documentedVendorSuccessor, vendorClaim } from "./vendor.js";

type Verdict = { result: GateEntry["result"]; reason?: string; location?: string };
type Gate = GateEntry["check"];
export type GateRun = { entry: GateEntry; reason?: string; location?: string };

const pass: Verdict = { result: "pass" };
const fail = (reason: string): Verdict => ({ result: "fail", reason });
const skip = (reason: string): Verdict => ({ result: "skipped", reason });

const apiNames = ({ usage = [] }: RegistryV2Rule) =>
  usage.flatMap((matcher) => {
    if (matcher.kind === "config-key") return [matcher.key];
    if (matcher.kind === "import") return [matcher.module];
    if (matcher.kind === "call") return matcher.targets.map((target) => `${matcher.module}.${target}`);
    const name = matcher.module ? `${matcher.module}.${matcher.symbol}` : matcher.symbol;
    return [matcher.option ? `${name}.${matcher.option}` : name];
  });

// A source rule shares its release range with every other API removed there; only a shared name is a repeat.
function differentApis(rule: RegistryV2Rule, other: RegistryV2Rule) {
  if (rule.usageScope !== "source") return false;
  const [own, theirs] = [apiNames(rule), apiNames(other)];
  const within = (left: string, right: string) => left === right || left.startsWith(`${right}.`);
  return (
    own.length > 0 &&
    theirs.length > 0 &&
    !own.some((left) => theirs.some((right) => within(left, right) || within(right, left)))
  );
}

async function json<T>(root: string, file: string, fallback?: T): Promise<T> {
  try {
    return JSON.parse(await readFile(join(root, file), "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT" && fallback !== undefined) return fallback;
    throw error;
  }
}

function verifiesNugetRecording(source: RegistryV2Rule["sources"][number], capture: Capture, live: Capture): boolean {
  const pin =
    /^https:\/\/raw\.githubusercontent\.com\/velella-sh\/ebb\/[a-f0-9]{40}\/importer-evidence\/nuget\/(\d{4}-\d{2}-\d{2})\/([\w.-]+)\.json$/u.exec(
      capture.url,
    );
  if (!pin || pin[1] !== source.archivedAt || (live.finalUrl ?? live.url) !== source.url) return false;
  const [day, packageName] = pin.slice(1);
  const registration = `https://api.nuget.org/v3/registration5-gz-semver2/${packageName}/`;
  if (source.url !== `${registration}index.json` && !source.url.startsWith(`${registration}page/`)) return false;
  try {
    const recorded = JSON.parse(capture.body);
    if (recorded.capturedAt !== day || recorded.package?.toLowerCase() !== packageName) return false;
    const responses = recorded.responses.filter((response: { url?: string }) => response.url === source.url);
    return responses.length === 1 && responses[0].observedBodySha256 === live.sha256;
  } catch {
    return false;
  }
}

function verifiesNpmRecording(source: RegistryV2Rule["sources"][number], capture: Capture, live: Capture): boolean {
  const pin =
    /^https:\/\/raw\.githubusercontent\.com\/velella-sh\/ebb\/[a-f0-9]{40}\/importer-evidence\/(?:npm-full|reverify)\/(\d{4}-\d{2}-\d{2})\/([a-f0-9]{64})\.(?:json|snapshot)$/u.exec(
      capture.url,
    );
  if (!pin || pin[1] !== source.archivedAt || pin[2] !== capture.sha256 || (live.finalUrl ?? live.url) !== source.url)
    return false;
  try {
    const recorded = JSON.parse(capture.body);
    const current = JSON.parse(live.body);
    if (
      typeof recorded.name !== "string" ||
      recorded.name !== current.name ||
      packageMetadataUrl(recorded.name) !== source.url ||
      recorded.url !== source.url ||
      !/^[a-f0-9]{64}$/u.test(recorded.upstreamSha256)
    )
      return false;
    if (
      !recorded.versions ||
      typeof recorded.versions !== "object" ||
      Array.isArray(recorded.versions) ||
      !current.versions ||
      typeof current.versions !== "object" ||
      Array.isArray(current.versions)
    )
      return false;
    const versions = Object.entries(recorded.versions as Record<string, { deprecated?: unknown }>);
    return (
      versions.length !== 0 &&
      versions.every(
        ([version, flags]) =>
          !!flags &&
          typeof flags === "object" &&
          !Array.isArray(flags) &&
          Object.keys(flags).every((key) => key === "deprecated") &&
          Object.hasOwn(current.versions, version) &&
          flags.deprecated === current.versions[version]?.deprecated,
      )
    );
  } catch {
    return false;
  }
}

function verifiedArchive(source: RegistryV2Rule["sources"][number], captures: ReadonlyMap<string, Capture>): Verdict {
  if (!source.archiveUrl && isPinnedDeclaration(source.url)) {
    return captures.has(source.url) ? pass : skip(`No verified response for ${source.url}`);
  }
  if (!source.archiveUrl) return fail(`No archive for ${source.url}`);
  if (!hasArchiveReference(source.archiveUrl, source.archivedAt))
    return fail(`Invalid archive timestamp or reference: ${source.archiveUrl}`);
  const timestamp = replayTimestamp(source.archiveUrl);
  const target = source.archiveUrl.replace(/^https:\/\/web\.archive\.org\/web\/\d{14}(?:[a-z]{2}_)?\//, "");
  if (timestamp && !matchesCaptureSource(new URL(source.url), new URL(target)))
    return fail(`Archive captures a different source: ${source.archiveUrl}`);
  const capture = captures.get(source.archiveUrl);
  if (!capture) return skip(`No verified response for ${source.archiveUrl}`);
  const finalUrl = capture.finalUrl ?? capture.url;
  if (timestamp) {
    const finalTarget = finalUrl.replace(/^https:\/\/web\.archive\.org\/web\/\d{14}(?:[a-z]{2}_)?\//, "");
    return replayTimestamp(finalUrl) === timestamp && matchesCaptureSource(new URL(source.url), new URL(finalTarget))
      ? pass
      : fail(`Archive redirected to a different capture: ${finalUrl}`);
  }
  const live = captures.get(source.url);
  return finalUrl === source.archiveUrl &&
    (vendorArchiveMatches(source.url, capture) ||
      (live &&
        (live.sha256 === capture.sha256 ||
          verifiesNugetRecording(source, capture, live) ||
          verifiesNpmRecording(source, capture, live))))
    ? pass
    : fail(`Archive bytes do not match the recorded source: ${source.archiveUrl}`);
}

function casesGate(rule: RegistryV2Rule, cases: readonly RuleCase[], invalidCases: ReadonlySet<RuleCase>): Verdict {
  const relevant = cases.filter((item) => item.purl === rule.purl || item.rules.includes(rule.id));
  if (relevant.some((item) => invalidCases.has(item)))
    return fail("A case for this component disagrees with the registry");
  if (!relevant.some((item) => item.rules.includes(rule.id))) return skip("No matching case names this rule");
  if (!parseVers(rule.vers).all && !relevant.some((item) => !versContains(rule.vers, item.version)))
    return skip("No non-matching version case for this range");
  return pass;
}

export async function machineGates(
  root: string,
  rules: readonly RegistryV2Rule[],
  today: string,
  evidence?: GateEvidence,
  historicalSchema?: string,
) {
  const [{ captures: recorded, claims }, locators, schema, files, drafts, calendars] = await Promise.all([
    evidence ?? readGateEvidence(root),
    json<Locators>(root, "tools/vendor-drift/locators.json", {}),
    JSON.parse(
      historicalSchema ?? (await readFile(new URL("../../../../schemas/rule.v2.schema.json", import.meta.url), "utf8")),
    ),
    readCases(root, true),
    readGateDrafts(root),
    json<Calendar[]>(root, "tools/importers/managed/calendars.json", []),
  ]);
  const captures = new Map<string, Capture>();
  for (const capture of recorded) {
    if (captures.has(capture.url)) throw new Error(`Duplicate recorded URL: ${capture.url}`);
    if (
      isIsoDate(capture.at) &&
      capture.at <= today &&
      capture.body &&
      createHash("sha256").update(capture.body).digest("hex") === capture.sha256
    )
      captures.set(capture.url, capture);
  }
  const managed = managedCalendarEvidence(calendars, captures);
  const byKey = new Map<string, RegistryV2Rule[]>();
  const byPurl = new Map<string, RegistryV2Rule[]>();
  for (const rule of rules) {
    const key = componentRangeKey(rule);
    const duplicate = byKey.get(key) ?? [];
    duplicate.push(rule);
    byKey.set(key, duplicate);
    const related = byPurl.get(rule.purl) ?? [];
    related.push(rule);
    byPurl.set(rule.purl, related);
  }
  const draftsByKey = new Map<string, typeof drafts>();
  for (const draft of drafts) {
    const key = componentRangeKey(draft.rule);
    const group = draftsByKey.get(key) ?? [];
    group.push(draft);
    draftsByKey.set(key, group);
  }
  const reviews = readRepositoryReviews(root);
  const cases = [...files.values()].flat();
  const match = caseMatcher(rules);
  const invalidCases = new Set(cases.filter((item) => match(item).join("\n") !== [...item.rules].sort().join("\n")));
  const schemaValid = new Ajv2020().compile(schema);

  return (rule: RegistryV2Rule, existing: boolean): GateRun[] => {
    const references = claims[rule.id] ?? [];
    const kind = ruleKind(rule, references);
    let range: VersRange | undefined;
    try {
      const parsed = parseVers(rule.vers);
      validateVersVersions(parsed);
      range = parsed;
    } catch {
      // Invalid input is reported by the range and schema gates.
    }
    const claim = !range
      ? { reason: "Invalid VERS range", location: undefined }
      : kind === "registry-flag"
        ? registryClaim(rule, references, captures)
        : (managed.claim(rule) ?? jvmClaim(rule, captures) ?? vendorClaim(rule, locators, captures));
    const key = componentRangeKey(rule);
    const complementary = (other: RegistryV2Rule) =>
      differentApis(rule, other) || managed.complementary(rule, other) || documentedVendorPhases(rule, other, captures);
    const otherRules = (byKey.get(key) ?? []).filter((other) => other !== rule && !complementary(other));
    const candidates = [
      ...otherRules.map((other) => ({ importer: "registry", rule: other })),
      ...(draftsByKey.get(key) ?? []),
    ];
    const conflict = candidates.find(
      (other) => !complementary(other.rule) && compareClaims({ importer: "registry", rule }, other),
    );
    const firstUnreachable = rule.sources.find(({ url }) => !captures.has(url));
    const archives = rule.sources.map((source) => verifiedArchive(source, captures));
    const archiveProblems = archives.filter(({ result }) => result !== "pass");
    const archive = archiveProblems.length
      ? {
          result: archiveProblems.some(({ result }) => result === "fail") ? ("fail" as const) : ("skipped" as const),
          reason: archiveProblems.map(({ reason }) => reason).join("; "),
        }
      : pass;
    const identityError = genericPolicyError(rule.purl, rule.ecosystem);
    const generic = auditGenericPurls([rule], [], reviews).rows[0];
    const rangeSane =
      !range || (!range.constraints.length && !range.all)
        ? fail("VERS is empty, invalid or non-canonical")
        : kind === "registry-flag" && range.all && (!("packageWide" in claim) || !claim.packageWide)
          ? fail("A registry flag must be package-wide to support VERS *")
          : pass;
    const checks: Partial<Record<Gate, Verdict>> = {
      schema: schemaValid(rule) ? pass : fail("Rule does not satisfy rule.v2.schema.json"),
      "rule-cases": range ? casesGate(rule, cases, invalidCases) : skip("Invalid VERS range"),
      "source-reachable": firstUnreachable ? skip(`No successful recorded response for ${firstUnreachable.url}`) : pass,
      "archive-verified": archive,
      "claim-on-source": claim.location ? { ...pass, location: claim.location } : fail(claim.reason!),
      "date-on-source":
        ("date" in claim && claim.date) ||
        (kind === "registry-flag" &&
          rule.deadline &&
          rule.sources.some(({ url, pointer }) => {
            const body = captures.get(url)?.body;
            if (!body) return false;
            if (
              !pointer ||
              !references.some(
                (reference) =>
                  reference.url === url &&
                  reference.pointer.slice(0, reference.pointer.lastIndexOf("/")) ===
                    pointer.slice(0, pointer.lastIndexOf("/")),
              )
            )
              return false;
            try {
              return evaluateJsonPointer(JSON.parse(body), pointer) === rule.deadline;
            } catch {
              return false;
            }
          }))
          ? pass
          : claim.location
            ? fail("Deadline is absent from the located evidence")
            : skip("No matching claim was located for the deadline"),
      "purl-canonical":
        purlIdentity(rule.purl) !== rule.purl
          ? fail("PURL is not a canonical component identity")
          : identityError
            ? fail(identityError)
            : generic?.class === "registered-type"
              ? {
                  result: existing ? "pass" : "fail",
                  reason: `Registered identity: ${generic.candidate}`,
                }
              : pass,
      "range-sane": rangeSane,
      "no-conflict": conflict ? fail(`Conflicting event or deadline: ${conflict.rule.id}`) : pass,
      "no-duplicate": otherRules.length
        ? fail(`Same component and VERS: ${otherRules.map(({ id }) => id).join(", ")}`)
        : pass,
      "successor-valid": successorGate(
        rule,
        byPurl,
        captures,
        (target) =>
          (!!target.vers && target.purl === rule.purl && managed.supported(rule, target.vers, today)) ||
          documentedModelSuccessor(rule, target.purl, target.vers, captures) ||
          documentedVendorSuccessor(rule, target.purl, target.vers, today, captures) ||
          jvmSuccessor(rule, target.purl, target.vers, captures, today) ||
          actionSuccessor(rule, target.purl, target.vers, captures),
      ),
    };
    const outcomes: GateRun[] = requiredGates(kind, rule).map((check) => {
      const { result, ...details } = checks[check]!;
      return { entry: { check, result, at: today, tool: gateVersion }, ...details };
    });
    if (claim.location) {
      // Registry flags come from the component's registry or maintainer metadata.
      const authoritative = kind === "registry-flag" || ("authoritative" in claim && claim.authoritative);
      outcomes.push({
        entry: { check: "claim-on-source", result: authoritative ? "pass" : "skipped", at: today, tool: authorityTool },
      });
    }
    return outcomes;
  };
}
