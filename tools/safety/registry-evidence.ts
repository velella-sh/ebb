import { metric } from "../metrics/header.js";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readRegistriesRest, REGISTRIES_REST_PATH, registryRestCoverage } from "../coverage/registries-rest.js";
import { parsePurl } from "../../src/purl.js";
import type { RegistryV2, RegistryV2Rule } from "../../src/registry.js";
import { parseVers, validateVersVersions, versContains } from "../../src/vers.js";
import { parseGoRetractions } from "../importers/go-retract.js";
import { nugetVersions } from "../importers/nuget-deprecation.js";
import { pypiSimpleVersions } from "../importers/pypi-http.js";
import { cargoIndexDocument, cargoIndexUrl, isCanonicalCargoVersion } from "../importers/rust-2.js";
import { readRecording } from "../importers/recording.js";
import { liveContext } from "../importers/run.js";
import { overlayDraft } from "../importers/diff.js";
import type { DraftRegistry, FetchOptions } from "../importers/types.js";
import { caseMatcher, registryRules, type RuleCase } from "../rules/rule-cases.js";
import { matchingClaimReferences, recordsClaim, registryClaim, type Capture } from "../rule-checks/machine/claim.js";
import { readGateEvidence, saveGateEvidence, type GateEvidence } from "../rule-checks/machine/recording.js";
import { nugetInventory, recordsSuccessor, successorEvidenceUrls } from "../rule-checks/machine/successor.js";
import { vendorArchiveName, vendorFeeds } from "../rule-checks/machine/vendor-feed.js";
import { archiveCommit } from "./npm-evidence.js";

const sha256 = (body: string) => createHash("sha256").update(body).digest("hex");

function sampleVersions(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>): string[] {
  const component = parsePurl(rule.purl);
  const pkg = component.namespace ? `${component.namespace}/${component.name}` : component.name;
  switch (component.type) {
    case "nuget":
      return nugetInventory(component, captures).map(({ version }) => version);
    case "composer": {
      const body = captures.get(`https://repo.packagist.org/p2/${pkg}.json`)?.body;
      return body
        ? (JSON.parse(body).packages[pkg] as { version?: string }[]).flatMap(({ version }) => version ?? [])
        : [];
    }
    case "golang":
      return rule.sources.flatMap(({ url }) => {
        const release = /\/@v\/(.*)\.mod$/u.exec(url)?.[1];
        if (!release) return [];
        const version = release.replace(/!([a-z])/gu, (_, letter: string) => letter.toUpperCase());
        const capture = captures.get(url);
        const retractions = capture && rule.id.endsWith(".retracted") ? parseGoRetractions(capture.body) : [];
        return [version, ...retractions.flatMap(({ low, high }) => [low, high])];
      });
    case "cargo": {
      const index = captures.get(cargoIndexUrl(pkg))?.body;
      if (index)
        return cargoIndexDocument(index).lines.flatMap((line) => {
          if (!line || typeof line !== "object") return [];
          const entry = line as { name?: unknown; vers?: unknown };
          return typeof entry.name === "string" &&
            entry.name.toLowerCase() === pkg.toLowerCase() &&
            typeof entry.vers === "string" &&
            isCanonicalCargoVersion(entry.vers)
            ? [entry.vers]
            : [];
        });
      const body = captures.get(`https://crates.io/api/v1/crates/${pkg}`)?.body;
      return body ? (JSON.parse(body).versions as { num: string }[]).map(({ num }) => num) : [];
    }
    case "pypi": {
      const body = captures.get(`https://pypi.org/simple/${pkg}/`)?.body;
      return body ? pypiSimpleVersions(body, pkg) : [];
    }
    default:
      return [];
  }
}

/** The raw file at the commit a source already cites. It cannot change, so it needs no new archive. */
function pinnedArchive({ url, archiveUrl }: RegistryV2Rule["sources"][number]) {
  const raw = url.replace(
    /^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/([a-f0-9]{40})\//u,
    "https://raw.githubusercontent.com/$1/$2/",
  );
  return raw !== url && raw === archiveUrl ? raw : undefined;
}

export async function prepareRegistryEvidence(
  root: string,
  directory: string,
  input: DraftRegistry,
  ids: readonly string[],
  day: string,
) {
  const vendor = vendorFeeds.has(input.importer);
  const casePath = join(root, "cases", `${input.ecosystem}.json`);
  const [recording, current, originalCases] = await Promise.all([
    readRecording(join(directory, "registry-evidence.json")),
    readGateEvidence(root),
    readFile(casePath, "utf8"),
  ]);
  if (recording.synthetic || recording.importer !== input.importer || recording.recordedAt !== input.observedAt)
    throw new Error("Unexpected registry evidence recording.");

  const archived = new Map(current.captures.map((entry) => [entry.url, entry]));
  const replies = new Map<string, Capture>();
  for (const { url, body, sha256 } of recording.responses) {
    if (body && sha256) replies.set(url, { url, sha256, at: recording.recordedAt, body });
  }
  // Existing rules can share a registration page or successor. Keep their live capture anchored.
  const protectedUrls = new Set(Object.values(current.claims).flatMap((refs) => refs.map(({ url }) => url)));
  for (const { url } of current.captures) {
    if (url.startsWith("https://raw.githubusercontent.com/")) protectedUrls.add(url);
  }
  const live = liveContext();
  const context = {
    ...live,
    async fetchText(url: string, options?: FetchOptions) {
      const prior = replies.get(url);
      if (prior && !options?.refresh) return prior.body;
      // Both vendors answer the cited address with a redirect, so read the page where it now lives.
      const target = url
        .replace(
          "https://packaging.python.org/specifications/",
          "https://packaging.python.org/en/latest/specifications/",
        )
        .replace("https://github.blog/changelog/", "https://blog.github.com/changelog/");
      const body = await live.fetchText(target, { ...options, redirect: "error" });
      replies.set(url, { url, body, sha256: sha256(body), at: day });
      return body;
    },
  };
  const failed: Record<string, Record<string, string>> = {};
  const files = new Map<string, string>();
  const prepared = new Map<
    string,
    { rule: RegistryV2Rule; captures: Capture[]; versions: string[]; repointed: RegistryV2Rule[] }
  >();
  const archivePaths = new Map<string, string>();
  let registry: Promise<Map<string, RegistryV2Rule>> | undefined;
  // An unreadable registry leaves every rule unknown.
  const registered = () =>
    (registry ??= registryRules(root).then(
      (all) => new Map(all.map((rule) => [rule.id, rule])),
      () => new Map(),
    ));
  /** The rules whose claims rest on a URL, if every one of them still holds against its newer response. */
  async function stillHeld(capture: Capture): Promise<RegistryV2Rule[] | undefined> {
    // Vendor feeds record no claims, and a pinned raw file is meant never to change.
    if (vendor || capture.url.startsWith("https://raw.githubusercontent.com/")) return;
    const owners = Object.entries(current.claims).filter(([, refs]) => refs.some(({ url }) => url === capture.url));
    // An unreadable registry keeps the old response anchored.
    const rules = await registered();
    const captures = new Map(archived).set(capture.url, capture);
    const held = owners.flatMap(([id]) => {
      const rule = rules.get(id);
      if (!rule) return [];
      const refs = matchingClaimReferences(rule, captures);
      return refs.some(({ url }) => url === capture.url) && !registryClaim(rule, refs, captures).reason ? [rule] : [];
    });
    return owners.length && held.length === owners.length ? held : undefined;
  }
  function remember(capture: Capture) {
    const path = vendor
      ? `importer-evidence/vendor-feeds/${day}/${vendorArchiveName(capture.url, capture.sha256)}`
      : `importer-evidence/registries-rest/${day}/${capture.sha256}`;
    files.set(path, capture.body);
    archivePaths.set(capture.url, path);
  }

  for (const rule of input.rules.filter(({ id }) => ids.includes(id))) {
    try {
      const sources = await Promise.all(
        rule.sources.map(async (source) => {
          const pinned = pinnedArchive(source);
          await context.fetchText(pinned ?? source.url);
          // The cited page and its raw file are recorded with the same bytes.
          if (pinned) replies.set(source.url, { ...replies.get(pinned)!, url: source.url });
          const capture = replies.get(source.url)!;
          return { ...source, accessedAt: capture.at };
        }),
      );
      // A promotion keeps the successor the registry rule names, so its evidence is needed too.
      const merged = overlayDraft((await registered()).get(rule.id), rule);
      for (const target of successorEvidenceUrls(merged)) {
        if (
          target.startsWith("https://proxy.golang.org/") &&
          [...replies.keys()].some((url) => url.endsWith("/@latest") && recordsSuccessor(merged, url))
        )
          continue;
        const match = /^https:\/\/api\.nuget\.org\/v3\/registration5-gz-semver2\/([^/]+)\/index\.json$/u.exec(target);
        if (match) await nugetVersions(context, match[1]!);
        else await context.fetchText(target);
      }
      const relevant = [...replies.values()].filter(
        ({ url }) => recordsClaim(rule, url) || recordsSuccessor(merged, url),
      );
      const repointed: RegistryV2Rule[] = [];
      let changed: Capture | undefined;
      for (const capture of relevant) {
        if (!protectedUrls.has(capture.url) || archived.get(capture.url)?.sha256 === capture.sha256) continue;
        const held = await stillHeld(capture);
        if (held) repointed.push(...held);
        else changed = capture;
      }
      if (changed) {
        failed[rule.id] = {
          "claim-on-source": `A checked-in claim still uses the previous capture of ${changed.url}.`,
        };
        continue;
      }
      const versions = vendor
        ? parseVers(rule.vers).constraints.flatMap((entry) => ("version" in entry ? [entry.version] : []))
        : // A version inventory can be a response the rule does not cite, such as PyPI's Simple index.
          sampleVersions(rule, replies);
      for (const source of sources) if (!pinnedArchive(source)) remember(replies.get(source.url)!);
      prepared.set(rule.id, { rule: { ...rule, sources }, captures: relevant, versions, repointed });
    } catch (error) {
      failed[rule.id] = { "source-reachable": (error as Error).message };
    }
  }

  const repo = process.env.GITHUB_REPOSITORY ?? "velella-sh/ebb";
  if (!/^[\w.-]+\/[\w.-]+$/u.test(repo)) throw new Error("Invalid registry archive repository.");
  const archive = files.size ? await archiveCommit(root, directory, files) : undefined;
  for (const item of prepared.values()) {
    item.rule.sources = item.rule.sources.map((source) => {
      if (pinnedArchive(source)) return source;
      const live = replies.get(source.url)!;
      const path = archivePaths.get(live.url)!;
      const url = `https://raw.githubusercontent.com/${repo}/${archive}/${path}`;
      item.captures.push({ ...live, url, finalUrl: url, at: day });
      return { ...source, archiveUrl: url, archivedAt: day };
    });
  }

  function buildEvidence(rules: readonly RegistryV2Rule[]) {
    const captures = new Map(archived);
    const claims = { ...current.claims };
    for (const rule of rules) {
      for (const capture of prepared.get(rule.id)?.captures ?? []) captures.set(capture.url, capture);
    }
    if (!vendor) {
      // A replaced response takes the claims that rested on the old one with it.
      for (const rule of rules)
        for (const owner of prepared.get(rule.id)?.repointed ?? [])
          claims[owner.id] = matchingClaimReferences(owner, captures);
      for (const rule of rules) claims[rule.id] = matchingClaimReferences(rule, captures);
    }
    return { captures: [...captures.values()], claims } satisfies GateEvidence;
  }

  function caseDocument(rules: readonly RegistryV2Rule[]) {
    const doc = JSON.parse(originalCases) as { cases: RuleCase[] };
    const match = caseMatcher(rules);
    const changed = new Set<string>();
    for (const rule of rules) {
      const item = prepared.get(rule.id);
      if (!item || item.rule.sources[0]?.archiveUrl !== rule.sources[0]?.archiveUrl) continue;
      changed.add(rule.purl);
      const range = parseVers(rule.vers);
      const prefix = range.scheme === "golang" ? "v" : "";
      const versions = [
        ...item.versions,
        ...range.constraints.flatMap((entry) => ("version" in entry ? [entry.version] : [])),
        `${prefix}0.0.0`,
        `${prefix}999999.0.0`,
      ].filter((version) => {
        try {
          validateVersVersions(`vers:${range.scheme}/${version}`);
          return true;
        } catch {
          return false;
        }
      });
      const positive = item.versions.find((version) => versions.includes(version) && versContains(rule.vers, version));
      const negative = versions.find((version) => !versContains(rule.vers, version));
      for (const version of [positive, negative]) {
        if (
          version &&
          !doc.cases.some((entry) => entry.purl === rule.purl && entry.version === version && !entry.scope)
        )
          doc.cases.push({ purl: rule.purl, version, rules: [] });
      }
    }
    for (const entry of doc.cases) if (changed.has(entry.purl)) entry.rules = match(entry);
    return JSON.stringify(doc, null, 2) + "\n";
  }

  return {
    failed,
    drafts: { ...input, rules: [...prepared.values()].map(({ rule }) => rule) },
    validation: {
      evidence: buildEvidence([...prepared.values()].map(({ rule }) => rule)),
      async withCases<T>(rules: readonly RegistryV2Rule[], evaluate: () => Promise<T>) {
        await writeFile(casePath, caseDocument(rules));
        try {
          return await evaluate();
        } finally {
          await writeFile(casePath, originalCases);
        }
      },
    },
    async save(_registry: RegistryV2, rules: readonly RegistryV2Rule[], accepted: readonly string[]) {
      await saveGateEvidence(root, buildEvidence(rules.filter(({ id }) => accepted.includes(id))));
      await writeFile(casePath, caseDocument(rules));
      const coverage =
        !vendor &&
        (await readRegistriesRest(root).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== "ENOENT") throw error;
          return undefined;
        }));
      if (coverage) {
        coverage.coverage = registryRestCoverage(coverage.measurements, rules);
        await writeFile(join(root, REGISTRIES_REST_PATH), JSON.stringify(metric(coverage), null, 2) + "\n");
      }
      await writeFile(join(directory, "archive-head"), `${archive}\n`);
    },
  };
}
