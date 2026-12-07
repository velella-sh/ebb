import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parsePurl, purlIdentity } from "../../../src/purl.js";
import { isIsoDate, type RegistryV2Rule } from "../../../src/registry.js";
import { parseVers, validateVersVersions, versContains, type VersRange } from "../../../src/vers.js";
import { hasArchiveReference, matchesCaptureSource, replayTimestamp } from "../../archive-reference.js";
import { compareClaims } from "../../importers/disagreements.js";
import { componentRangeKey } from "../../importers/diff.js";
import { packageMetadataUrl, registryUrl } from "../../importers/npm.js";
import { simpleUrl } from "../../importers/pypi.js";
import { auditGenericPurls, readRepositoryReviews } from "../../purl-audit.js";
import { caseMatcher, readCases, type RuleCase } from "../../rule-cases.js";
import { evaluateJsonPointer } from "../../check-sources.js";
import type { Locators } from "../../vendor-drift/locator.js";
import { gateVersion, requiredGates, type GateEntry } from "../gates.js";
import { registryClaim, ruleKind, type Capture } from "./claim.js";
import { readGateEvidence } from "./recording.js";
import { vendorClaim } from "./vendor.js";

type Verdict = { result: GateEntry["result"]; reason?: string; location?: string };
type Gate = GateEntry["check"];
export type GateRun = { entry: GateEntry; reason?: string; location?: string };

const pass: Verdict = { result: "pass" };
const fail = (reason: string): Verdict => ({ result: "fail", reason });
const skip = (reason: string): Verdict => ({ result: "skipped", reason });

async function json<T>(root: string, file: string, fallback?: T): Promise<T> {
  try {
    return JSON.parse(await readFile(join(root, file), "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT" && fallback !== undefined) return fallback;
    throw error;
  }
}

function verifiedArchive(source: RegistryV2Rule["sources"][number], captures: ReadonlyMap<string, Capture>): Verdict {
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
  return finalUrl === source.archiveUrl && live?.sha256 === capture.sha256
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

const retired = new Set(["deprecated", "end-of-life", "end-of-support", "removed"]);

function successorGate(
  rule: RegistryV2Rule,
  byPurl: ReadonlyMap<string, RegistryV2Rule[]>,
  captures: ReadonlyMap<string, Capture>,
): Verdict {
  const replacements = rule.replacements?.length
    ? rule.replacements
    : rule.replacement
      ? [{ purl: rule.replacement, vers: undefined }]
      : [];
  for (const replacement of replacements) {
    if (!replacement.purl.startsWith("pkg:")) return skip("Free-form successor has no verifiable PURL");
    const component = parsePurl(replacement.purl);
    const identity = purlIdentity(component);
    const related = byPurl.get(identity) ?? [];
    const name = component.namespace ? `${component.namespace}/${component.name}` : component.name;
    let latest: string | undefined;
    let exists = related.length > 0;
    try {
      if (component.type === "npm") {
        const capture = captures.get(registryUrl(name)) ?? captures.get(packageMetadataUrl(name));
        if (capture) {
          const response = JSON.parse(capture.body);
          const version = response["dist-tags"]?.latest ?? response.version;
          if (response.name !== name || typeof version !== "string")
            return fail(`Invalid registry response for ${identity}`);
          if (response.deprecated || response.versions?.[version]?.deprecated)
            return fail(`Latest successor release is deprecated: ${identity}`);
          latest = version;
          exists = true;
        }
      } else if (component.type === "pypi") {
        const capture = captures.get(`https://pypi.org/pypi/${name}/json`);
        if (capture) {
          const response = JSON.parse(capture.body);
          if (
            typeof response.info?.name !== "string" ||
            simpleUrl(response.info.name) !== simpleUrl(name) ||
            typeof response.info.version !== "string"
          )
            return fail(`Invalid registry response for ${identity}`);
          if (response.info.classifiers?.includes("Development Status :: 7 - Inactive"))
            return fail(`Successor is inactive: ${identity}`);
          latest = response.info.version;
          exists = true;
        }
      }
    } catch {
      return fail(`Malformed successor registry response for ${identity}`);
    }
    if (!exists) return fail(`Successor ${identity} has no registry evidence`);
    const ending = related.filter(({ event }) => retired.has(event));
    const deprecated = ending.find(
      (other) => parseVers(other.vers).all || (latest && versContains(other.vers, latest)),
    );
    if (deprecated) return fail(`Successor ${identity} is covered by ${deprecated.id}`);
    if (!latest && ending.length) return skip(`Newest successor release is unknown: ${identity}`);
    if (latest && replacement.vers && !versContains(replacement.vers, latest))
      return fail(`Latest successor release ${latest} is outside ${replacement.vers}`);
  }
  return pass;
}

export async function machineGates(root: string, rules: readonly RegistryV2Rule[], today: string) {
  const [{ captures: recorded, claims }, locators, schema, files] = await Promise.all([
    readGateEvidence(root),
    json<Locators>(root, "tools/vendor-drift/locators.json", {}),
    JSON.parse(await readFile(new URL("../../../../schemas/rule.v2.schema.json", import.meta.url), "utf8")),
    readCases(root),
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
        : vendorClaim(rule, locators, captures);
    const otherRules = (byKey.get(componentRangeKey(rule)) ?? []).filter((other) => other !== rule);
    const conflict = otherRules.find((other) =>
      compareClaims({ importer: "registry", rule }, { importer: "registry", rule: other }),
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
          : generic?.class === "registered-type"
            ? {
                result: existing ? "pass" : "fail",
                reason: `Registered identity: ${generic.candidate}`,
              }
            : pass,
      "range-sane": rangeSane,
      "no-conflict": conflict ? fail(`Conflicting event or deadline: ${conflict.id}`) : pass,
      "no-duplicate": otherRules.length
        ? fail(`Same component and VERS: ${otherRules.map(({ id }) => id).join(", ")}`)
        : pass,
      "successor-valid": successorGate(rule, byPurl, captures),
    };
    return requiredGates(kind, rule).map((check) => {
      const { result, ...details } = checks[check]!;
      return { entry: { check, result, at: today, tool: gateVersion }, ...details };
    });
  };
}
