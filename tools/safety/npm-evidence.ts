import { metric } from "../metrics/header.js";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { NPM_FULL_COVERAGE, npmRegistryCoverage } from "../coverage/npm-full.js";
import { NPM_SELECTION, type NpmSelection } from "../importers/selection/npm-top.js";
import type { RegistryV2, RegistryV2Rule } from "../../src/registry.js";
import { isValidStrictSemver } from "../../src/vers/semver.js";
import { versContains } from "../../src/vers.js";
import { readRecording } from "../importers/recording.js";
import { npmPackageName, packageMetadataUrl } from "../importers/npm.js";
import type { DraftRegistry } from "../importers/types.js";
import { caseMatcher, type RuleCase } from "../rules/rule-cases.js";
import { matchingClaimReferences, type Capture } from "../rule-checks/machine/claim.js";
import { readGateEvidence, saveGateEvidence, type GateEvidence } from "../rule-checks/machine/recording.js";
import { successorEvidenceUrls } from "../rule-checks/machine/successor.js";

const casePath = "cases/npm.json";
// Registry flags can name a dated event or a deprecating release in their free text.
const possibleDeadline =
  /\b(?:19|20)\d{2}\b|\bdeprecat(?:ed|ion)\s+(?:since|in|from|as of|starting)\s+(?:v(?:ersion)?\s*)?\d/iu;
const digest = (body: string) => createHash("sha256").update(body).digest("hex");

export async function archiveCommit(root: string, directory: string, files: ReadonlyMap<string, string>) {
  const temp = await mkdtemp(join(directory, "archive-"));
  const env = { ...process.env, GIT_INDEX_FILE: join(temp, "index") };
  function git(args: string[], input?: string) {
    return execFileSync(
      "git",
      [
        "-c",
        "user.name=github-actions[bot]",
        "-c",
        "user.email=41898282+github-actions[bot]@users.noreply.github.com",
        ...args,
      ],
      { cwd: root, env, input, encoding: "utf8" },
    ).trim();
  }
  try {
    git(["read-tree", "HEAD"]);
    for (const [path, body] of files) {
      const blob = git(["hash-object", "-w", "--stdin"], body);
      git(["update-index", "--add", "--cacheinfo", `100644,${blob},${path}`]);
    }
    const tree = git(["write-tree"]);
    return git(["commit-tree", tree, "-p", "HEAD", "-m", "Record immutable registry evidence"]);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export async function prepareNpmEvidence(
  root: string,
  directory: string,
  input: DraftRegistry,
  ids: readonly string[],
  day: string,
  registry: RegistryV2,
) {
  const [recording, current, originalCases] = await Promise.all([
    readRecording(join(directory, "registry-evidence.json")),
    readGateEvidence(root),
    readFile(join(root, casePath), "utf8"),
  ]);
  if (recording.synthetic || recording.importer !== input.importer || recording.recordedAt !== input.observedAt)
    throw new Error("Unexpected npm evidence recording.");
  const byUrl = new Map(current.captures.map((entry) => [entry.url, entry]));
  const claimOwners = new Map<string, Set<string>>();
  for (const [id, refs] of Object.entries(current.claims)) {
    for (const { url } of refs) {
      const owners = claimOwners.get(url) ?? new Set<string>();
      owners.add(id);
      claimOwners.set(url, owners);
    }
  }
  const responses = new Map(recording.responses.map((entry) => [entry.url, entry]));
  const currentRules = new Map(registry.rules.map((rule) => [rule.id, rule]));
  const files = new Map<string, string>();
  const prepared = new Map<string, { rule: RegistryV2Rule; captures: Capture[]; versions: string[]; path: string }>();
  const failed: Record<string, Record<string, string>> = {};
  for (const original of input.rules.filter(({ id }) => ids.includes(id))) {
    if (!original.replacements?.length && !original.noSuccessor) {
      failed[original.id] = { "successor-valid": "The publisher-named package did not pass the successor check." };
      continue;
    }
    const name = npmPackageName(original.purl);
    const url = packageMetadataUrl(name);
    const source = original.sources.find((source) => source.url === url);
    const reply = responses.get(url);
    if (!source || !reply?.body) {
      failed[original.id] = { "claim-on-source": "No captured npm packument." };
      continue;
    }
    const doc = JSON.parse(reply.body);
    const docUrl = doc.url ?? url;
    const upstreamSha256 = doc.upstreamSha256 ?? digest(reply.body);
    if (
      docUrl !== url ||
      typeof upstreamSha256 !== "string" ||
      !/^[a-f0-9]{64}$/u.test(upstreamSha256) ||
      doc.name !== name ||
      !doc.versions
    ) {
      failed[original.id] = { "claim-on-source": "Invalid compact npm registry evidence." };
      continue;
    }
    const incumbent = currentRules.get(original.id);
    const needsDateEvidence = !(
      original.deadline ||
      original.noDeadline ||
      incumbent?.deadline ||
      incumbent?.noDeadline
    );
    const versions = Object.keys(doc.versions).filter(isValidStrictSemver);
    const mentionsDeadline = (version: string) => {
      const flag = doc.versions[version].deprecated;
      return typeof flag === "string" && possibleDeadline.test(flag) && versContains(original.vers, version);
    };
    if (needsDateEvidence && versions.some(mentionsDeadline)) {
      failed[original.id] = { "deadline-evidence": "Review the date or release named by the npm deprecation notice." };
      continue;
    }
    const body =
      JSON.stringify({
        url: docUrl,
        upstreamSha256,
        name,
        modified: doc.modified,
        "dist-tags": doc["dist-tags"],
        versions: Object.fromEntries(
          versions.map((version) => {
            const flag = doc.versions[version].deprecated;
            return [version, typeof flag === "string" ? { deprecated: flag } : {}];
          }),
        ),
      }) + "\n";
    const sha256 = digest(body);
    if ([...(claimOwners.get(url) ?? [])].some((id) => id !== original.id) && byUrl.get(url)?.sha256 !== sha256) {
      failed[original.id] = { "claim-on-source": "A recorded claim still uses the previous capture of this URL." };
      continue;
    }
    const path = `importer-evidence/npm-full/${day}/${sha256}.json`;
    const captures: Capture[] = [{ url, sha256, at: recording.recordedAt, body }];
    for (const target of successorEvidenceUrls(original)) {
      if (claimOwners.has(target)) continue;
      const response = responses.get(target);
      if (response?.body && response.sha256)
        captures.push({ url: target, body: response.body, sha256: response.sha256, at: recording.recordedAt });
    }
    files.set(path, body);
    prepared.set(original.id, {
      rule: {
        ...original,
        ...(needsDateEvidence && {
          noDeadline: { reason: "vendor-gives-no-date", source: url, checkedAt: day },
        }),
        sources: [{ ...source, accessedAt: recording.recordedAt }],
      },
      captures,
      path,
      versions,
    });
  }
  const repo = process.env.GITHUB_REPOSITORY ?? "velella-sh/ebb";
  if (!/^[\w.-]+\/[\w.-]+$/u.test(repo)) throw new Error("Invalid npm archive repository.");
  const archive = files.size ? await archiveCommit(root, directory, files) : undefined;
  for (const item of prepared.values()) {
    const archiveUrl = `https://raw.githubusercontent.com/${repo}/${archive}/${item.path}`;
    item.rule.sources[0] = { ...item.rule.sources[0]!, archiveUrl, archivedAt: day };
    item.captures.push({ ...item.captures[0]!, url: archiveUrl, finalUrl: archiveUrl });
  }

  function buildEvidence(rules: readonly RegistryV2Rule[]): GateEvidence {
    const captures = new Map(byUrl);
    const claims = { ...current.claims };
    for (const rule of rules)
      for (const capture of prepared.get(rule.id)?.captures ?? []) captures.set(capture.url, capture);
    for (const rule of rules) claims[rule.id] = matchingClaimReferences(rule, captures);
    return { captures: [...captures.values()], claims };
  }

  function casesFor(rules: readonly RegistryV2Rule[]): RuleCase[] {
    const cases: RuleCase[] = [];
    const match = caseMatcher(rules);
    for (const rule of rules) {
      const item = prepared.get(rule.id);
      if (!item || rule.sources[0]?.archiveUrl !== item.rule.sources[0]?.archiveUrl) continue;
      const positive = item.versions.find((version) => versContains(rule.vers, version));
      if (!positive) continue;
      const majors = item.versions.map((version) => Number(version.replace(/^v/u, "").split(".", 1)[0]));
      const next = Math.max(...majors) + 1;
      const negative = [...item.versions, "0.0.0", `${next}.0.0`].find(
        (version) => isValidStrictSemver(version) && !versContains(rule.vers, version),
      );
      for (const version of [positive, negative]) {
        if (!version) continue;
        const test = { purl: rule.purl, version, rules: [] as string[] };
        test.rules = match(test);
        if (!cases.some((item) => item.purl === test.purl && item.version === test.version)) cases.push(test);
      }
    }
    return cases;
  }

  function caseDocument(rules: readonly RegistryV2Rule[]) {
    const old = JSON.parse(originalCases) as { cases: RuleCase[] };
    old.cases.push(
      ...casesFor(rules).filter(
        (entry) =>
          !old.cases.some((prior) => prior.purl === entry.purl && prior.version === entry.version && !prior.scope),
      ),
    );
    return JSON.stringify(old, null, 2) + "\n";
  }

  return {
    failed,
    drafts: { ...input, rules: [...prepared.values()].map(({ rule }) => rule) },
    validation: {
      evidence: buildEvidence([...prepared.values()].map(({ rule }) => rule)),
      async withCases<T>(rules: readonly RegistryV2Rule[], evaluate: () => Promise<T>) {
        const path = join(root, casePath);
        await writeFile(path, caseDocument(rules));
        try {
          return await evaluate();
        } finally {
          await writeFile(path, originalCases);
        }
      },
    },
    async save(registry: RegistryV2, rules: readonly RegistryV2Rule[], accepted: readonly string[]) {
      const promoted = rules.filter(({ id }) => accepted.includes(id));
      const evidence = buildEvidence(promoted);
      // The publisher captures and case data must travel with the registry PR.
      await saveGateEvidence(root, evidence);
      await writeFile(join(root, casePath), caseDocument(rules));
      const coverageFile = join(root, NPM_FULL_COVERAGE);
      const selection = JSON.parse(await readFile(join(root, NPM_SELECTION), "utf8")) as NpmSelection;
      const coverage = JSON.parse(await readFile(coverageFile, "utf8"));
      coverage.registry = npmRegistryCoverage(selection, registry);
      await writeFile(coverageFile, JSON.stringify(metric(coverage), null, 2) + "\n");
      await writeFile(join(directory, "archive-head"), `${archive}\n`);
    },
  };
}
