import { test } from "node:test";
import { packRelease } from "../tools/build/pack-minify.js";
import { timeTransition } from "../tools/sources/transitions.js";

import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, it } from "node:test";
import { decodeRegistry } from "../src/packed/compact-registry.js";
import type { RegistryV2 } from "../src/registry.js";
import type { rulesFor } from "../src/rules-for.js";
import { NPM_FULL_COVERAGE, npmRegistryCoverage, type NpmPackedCheck } from "../tools/coverage/npm-full.js";
import { NPM_SELECTION, type NpmSelection } from "../tools/importers/selection/npm-top.js";
import { readRegistriesRest, registriesRest, registryRestCoverage } from "../tools/coverage/registries-rest.js";
import { COVERAGE_PATH } from "../tools/coverage/pypi-maven-full.js";
import type { CheckResult } from "../src/check.js";
import { gateVersion, requiredGates } from "../tools/rule-checks/gates.js";
import { previousGateVersions } from "../src/evidence-gates.js";
import { packageTarball } from "./package-tarball.js";
import { StdioJsonRpcSession } from "./mcp/stdio-wait.js";

const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const repoRoot = resolve(".");

function registries(): RegistryV2[] {
  return readdirSync(join(repoRoot, "registry"))
    .filter((name) => name.endsWith(".json") && !name.startsWith("sources.lock") && !name.startsWith("_"))
    .sort()
    .map((name) => JSON.parse(readFileSync(join(repoRoot, "registry", name), "utf8")) as RegistryV2)
    .filter((registry) => Array.isArray(registry.rules) && registry.rules.length > 0);
}

describe("archive references and the review trail in the packed package", () => {
  it("returns the registry's archive references and review trail from every entry point", async () => {
    const temp = mkdtempSync(join(tmpdir(), "ebb-packed-trail-"));
    let child: ChildProcessWithoutNullStreams | undefined;
    let session: StdioJsonRpcSession | undefined;
    try {
      const tarball = packageTarball(repoRoot, temp);
      const app = join(temp, "app");
      mkdirSync(app);
      writeFileSync(join(app, "package.json"), '{"name":"ebb-trail-consumer","private":true,"type":"module"}\n');
      execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      const installed = join(app, "node_modules", "@velella", "ebb");
      const api = (await import(pathToFileURL(join(installed, "dist", "src", "index.js")).href)) as {
        check: (purl: string, version: string) => CheckResult;
        rulesFor: typeof rulesFor;
        sourcesOf: (id: string) => {
          title: string;
          summary: string;
          singleSource?: RegistryV2["rules"][number]["singleSource"];
          sources: Array<{ title: string; url: string; archiveUrl?: string }>;
          reviewDue?: string;
          reviewer: string;
          importer?: string;
          checks?: RegistryV2["rules"][number]["provenance"]["checks"];
        };
        stale: (options: { asOf: string }) => {
          stale: Array<{
            ruleId: string;
            reviewDue?: string;
            checks?: unknown;
          }>;
        };
      };

      for (const [purl, version, id, date] of [
        ["pkg:github/python/cpython", "3.8.1", "python.runtime.eol-3.9-and-older", "2024-10-07"],
        ["pkg:github/actions/checkout", "4.1.0", "github-actions.checkout.node20", "2026-09-23"],
        ["pkg:npm/request", "2.88.2", "npm.package.request.deprecated", "2020-02-11"],
      ] as const) {
        const match = api.check(purl, version).matches.find((m) => m.ruleId === id);
        assert.ok(match, id);
        assert.equal(match.date, date, id);
      }
      for (const [id, purl, version, importer] of [
        ["nodejs.runtime.eol-20", "pkg:generic/nodejs", "20.18.0", "nodejs-schedule"],
        ["container.host-alpine.eol-3.24", "pkg:generic/alpine", "3.24.0", "distro-alpine"],
        ["container.host-debian.eol-13", "pkg:generic/debian", "13.0.0", "distro-debian"],
        ["container.host-ubuntu.eol-24.04", "pkg:generic/ubuntu", "24.4.0", "distro-ubuntu"],
        ["container.host-sles.eol-16.1", "pkg:generic/sles", "16.1.0", "vendor-sles"],
        [
          "database.aws-rds-postgres.scheduled-end-of-support-15",
          "pkg:generic/aws-rds/postgres",
          "15.0",
          "vendor-rds-postgres",
        ],
      ] as const) {
        assert.ok(
          api.check(purl, version).matches.some(({ ruleId }) => ruleId === id),
          id,
        );
        const trail = api.sourcesOf(id);
        assert.equal(trail.importer, importer);
        assert.ok(
          [gateVersion, ...previousGateVersions].some((tool) => tool === trail.reviewer),
          id,
        );
      }

      const coverage = JSON.parse(readFileSync(join(repoRoot, COVERAGE_PATH), "utf8")) as {
        packedChecks: { id: string; purl: string; version: string }[];
        maven: { relocations: { id: string; purl: string; version: string; outcome: string }[] };
      };
      const cases = coverage.packedChecks;
      assert.ok(cases.some(({ purl }) => purl.startsWith("pkg:pypi/")));
      assert.ok(cases.some(({ purl }) => purl.startsWith("pkg:maven/")));
      const registryRules = registries().flatMap(({ rules }) => rules);
      for (const rule of registryRules) {
        if (
          !["dotnet-2", "php-2", "npm-deprecated", "npm-deprecated-versions"].includes(rule.provenance.importer ?? "")
        )
          continue;
        const trail = api.sourcesOf(rule.id);
        assert.equal(trail.title, rule.title, rule.id);
        assert.equal(trail.summary, rule.summary, rule.id);
        assert.deepEqual(trail.singleSource, rule.singleSource, rule.id);
      }
      const nuget = api.check("pkg:nuget/System.Reactive.Compatibility", "6.1.0");
      assert.equal(nuget.status, "deprecated");
      const match = nuget.matches[0]!;
      const trail = api.sourcesOf(match.ruleId);
      assert.match(
        trail.summary,
        /^NuGet marks 1 listed stable version of System.Reactive.Compatibility as deprecated /,
      );
      assert.deepEqual(
        match.sources.map((s) => s.title),
        trail.sources.map((s) => s.title),
      );
      assert.equal(
        api.sourcesOf("npm.package.request.deprecated").summary,
        "The package is fully deprecated and no new changes are expected.",
      );
      for (const { id, purl, version } of cases) {
        const verdict = api.check(purl, version);
        const rules = api.rulesFor(purl);
        const matched = verdict.matches.find(({ ruleId }) => ruleId === id);
        const expected = registryRules.find(({ id: ruleId, purl: component }) => ruleId === id && component === purl);
        assert.ok(expected, `Missing registry evidence for ${purl}@${version}`);
        assert.ok([gateVersion, ...previousGateVersions].some((tool) => tool === expected.provenance.reviewer));
        assert.equal(api.sourcesOf(id).reviewer, expected.provenance.reviewer);
        assert.ok(matched, `No verified packed finding for ${purl}@${version}`);
        assert.ok(rules.some(({ id }) => id === matched.ruleId));
      }
      for (const { purl, version, id, outcome } of coverage.maven.relocations) {
        assert.equal(
          api.check(purl, version).matches.some(({ ruleId }) => ruleId === id),
          outcome !== "uncovered",
        );
      }

      const expanded = await readRegistriesRest(repoRoot);
      const expandedRegistries = registriesRest.map((ecosystem) => readInstalledRegistry(installed, ecosystem));
      assert.deepEqual(
        registryRestCoverage(
          expanded.measurements,
          expandedRegistries.flatMap(({ rules }) => rules),
        ),
        expanded.coverage,
      );
      for (const { ecosystem, rules } of expandedRegistries) {
        const sample = expanded.packedChecks.find(({ id }) => rules.some((rule) => rule.id === id));
        assert.ok(sample, `Missing packed acceptance case for ${ecosystem}`);
        const evidence = rules.find((rule) => rule.id === sample.id);
        assert.ok(evidence, sample.id);
        assert.ok([gateVersion, ...previousGateVersions].some((tool) => tool === evidence.provenance.reviewer));
        assert.equal(api.sourcesOf(sample.id).reviewer, evidence.provenance.reviewer);
        assert.ok(api.rulesFor(sample.purl).some(({ id }) => id === sample.id));
        assert.ok(api.check(sample.purl, sample.version).matches.some(({ ruleId }) => ruleId === sample.id));
      }

      const npm = JSON.parse(readFileSync(join(repoRoot, NPM_FULL_COVERAGE), "utf8")) as {
        registry: ReturnType<typeof npmRegistryCoverage>;
        packedChecks: NpmPackedCheck[];
        dependencyParents: Record<string, string>;
      };
      const selection = JSON.parse(readFileSync(join(repoRoot, NPM_SELECTION), "utf8")) as NpmSelection;
      const packedNpm = readInstalledRegistry(installed, "npm");
      assert.deepEqual(npmRegistryCoverage(selection, packedNpm), npm.registry);
      assert.ok(npm.packedChecks.some(({ kind }) => kind === "direct"));
      assert.ok(npm.packedChecks.some(({ kind }) => kind === "dependency"));
      for (const { id, purl, version, negative } of npm.packedChecks) {
        const evidence = packedNpm.rules.find((rule) => rule.id === id);
        assert.ok(evidence, id);
        assert.ok([gateVersion, ...previousGateVersions].some((tool) => tool === evidence.provenance.reviewer));
        assert.equal(api.sourcesOf(id).reviewer, evidence.provenance.reviewer);
        assert.ok(api.rulesFor(purl).some((rule) => rule.id === id));
        assert.ok(api.check(purl, version).matches.some(({ ruleId }) => ruleId === id));
        assert.ok(api.check(purl, negative).matches.every(({ ruleId }) => ruleId !== id));
        const cli = JSON.parse(
          execFileSync(npxCmd, ["--offline", "@velella/ebb", "check", purl, version, "--json", "--fail-on", "error"], {
            cwd: app,
            encoding: "utf8",
          }),
        ) as CheckResult;
        assert.ok(cli.matches.some(({ ruleId }) => ruleId === id));
      }

      // Rules the declaration path promoted: the packed package answers check() for each of them, from the
      // tarball and not from src/. Every one came from a project in the declaration index.
      const indexed = new Set(
        (
          JSON.parse(readFileSync(join(repoRoot, "registry", "declared.json"), "utf8")) as {
            entries: { component: string }[];
          }
        ).entries.map(({ component }) => component),
      );
      const declared = registryRules.filter(({ provenance }) => provenance.importer === "declared");
      const declaredCases = JSON.parse(readFileSync(join(repoRoot, "cases", "python.json"), "utf8")) as {
        cases: { purl: string; version: string; rules: string[] }[];
      };
      const everyCase = ["npm", "python"].flatMap(
        (name) =>
          (JSON.parse(readFileSync(join(repoRoot, "cases", `${name}.json`), "utf8")) as typeof declaredCases).cases,
      );
      for (const promoted of declared) {
        assert.ok(indexed.has(promoted.purl), `${promoted.id} has no declaration index entry`);
        assert.equal(promoted.sources[0]?.url.startsWith("https://raw.githubusercontent.com/"), true, promoted.id);
        const positive = everyCase.find(({ purl, rules }) => purl === promoted.purl && rules.includes(promoted.id));
        assert.ok(positive, `${promoted.id} has no matching case`);
        assert.ok(api.check(promoted.purl, positive.version).matches.some(({ ruleId }) => ruleId === promoted.id));
        assert.equal(api.sourcesOf(promoted.id).importer, "declared");
      }

      // The rule the Tuesday workflow merged without a human commit: the packed package gives the recorded
      // verdict and confidence. The current reviewer follows the latest successful evidence replay.
      const mergedPath = join(repoRoot, "metrics", "promote", "auto-merged-rule.json");
      const merged = JSON.parse(readFileSync(mergedPath, "utf8")) as {
        ruleId: string;
        purl: string;
        version: string;
        humanCommits: number;
        packed: { status: string; reviewer: string; confidence: string };
      };
      assert.equal(merged.humanCommits, 0);
      const mergedCheck = api.check(merged.purl, merged.version);
      const mergedMatch = mergedCheck.matches.find(({ ruleId }) => ruleId === merged.ruleId);
      assert.ok(mergedMatch, `${merged.ruleId} does not match ${merged.version} in the packed package`);
      assert.equal(mergedCheck.status, merged.packed.status);
      assert.equal(mergedMatch.confidence, merged.packed.confidence);
      const current = registryRules.find(({ id }) => id === merged.ruleId)!;
      const reviewed = api.sourcesOf(merged.ruleId);
      assert.equal(reviewed.reviewer, current.provenance.reviewer);
      assert.ok([gateVersion, ...previousGateVersions].some((tool) => tool === merged.packed.reviewer));
      assert.ok([gateVersion, ...previousGateVersions].some((tool) => tool === reviewed.reviewer));
      assert.deepEqual(reviewed.checks, current.provenance.checks);

      // One rule per registry file: the packed data returns the registry's archive references unchanged.
      for (const registry of registries()) {
        const rule = registry.rules[0]!;
        const trail = api.sourcesOf(rule.id);
        assert.equal(trail.sources.length, rule.sources.length, rule.id);
        for (const [index, source] of rule.sources.entries()) {
          assert.equal(trail.sources[index]!.archiveUrl, source.archiveUrl, `${rule.id} source ${index}`);
        }
      }

      // One rule with a recorded check trail: all four entry points agree with the registry.
      const rule = registries()
        .flatMap((registry) => registry.rules)
        .find((candidate) => candidate.provenance.checks?.length);
      assert.ok(rule, "the registry records at least one check trail");
      const checks = rule.provenance.checks;
      const viaApi = api.sourcesOf(rule.id);
      assert.deepEqual(viaApi.checks, checks);
      const reviewDue = viaApi.reviewDue;
      assert.match(reviewDue ?? "", /^\d{4}-\d{2}-\d{2}$/u);

      const finding = api.stale({ asOf: "2099-01-01" }).stale.find(({ ruleId }) => ruleId === rule.id);
      assert.ok(finding);
      assert.deepEqual(finding.checks, checks);
      assert.equal(finding.reviewDue, reviewDue);

      const bin = join(app, "node_modules", ".bin", "ebb");
      const viaCli = JSON.parse(
        execFileSync(bin, ["sources", rule.id, "--json"], {
          cwd: app,
          encoding: "utf8",
        }),
      ) as {
        checks?: unknown;
        reviewDue?: string;
      };
      assert.deepEqual(viaCli.checks, checks);
      assert.equal(viaCli.reviewDue, reviewDue);

      child = spawn(bin, ["mcp"], {
        cwd: app,
        stdio: ["pipe", "pipe", "pipe"],
      });
      session = new StdioJsonRpcSession(child, { timeoutMs: 10000 });
      session.write({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "trail", version: "1.0.0" },
        },
      });
      await session.waitForResponse(1);
      session.write({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "sources_of", arguments: { ruleId: rule.id } },
      });
      const response = (await session.waitForResponse(2)) as {
        result: { isError: boolean; content: Array<{ text: string }> };
      };
      assert.equal(response.result.isError, false);
      const viaMcp = JSON.parse(response.result.content[0]!.text) as {
        checks?: unknown;
        reviewDue?: string;
      };
      assert.deepEqual(viaMcp.checks, checks);
      assert.equal(viaMcp.reviewDue, reviewDue);
      const packedVerdict = api.check("pkg:golang/github.com/azure/go-autorest/autorest/azure/cli", "v0.4.7");
      const packedMatch = packedVerdict.matches.find(
        ({ ruleId }) => ruleId === "go.module.github.com.azure.go.autorest.autorest.azure.cli.deprecated",
      );
      assert.equal(packedVerdict.status, "deprecated");
      assert.equal(packedMatch?.confidence, "confirmed");
      assert.match(api.sourcesOf(packedMatch.ruleId).reviewer, /^ebb-gates@\d+$/u);
      const samples = [
        ["registry-flag", "go.module.github.com.azure.go.autorest.autorest.azure.cli.deprecated"],
        ["vendor-page", "serverless.aws-lambda.java25"],
      ] as const;
      for (const [index, [kind, id]] of samples.entries()) {
        const rule = registries()
          .flatMap(({ rules }) => rules)
          .find((rule) => rule.id === id);
        assert.ok(rule);
        const apiResult = api.sourcesOf(id);
        assert.match(apiResult.reviewer, /^ebb-gates@\d+$/u);
        assert.equal(apiResult.reviewer, rule.provenance.reviewer);
        const expected = requiredGates(kind, rule);
        const entries = apiResult.checks?.filter(
          ({ tool, result }) => tool === apiResult.reviewer && result === "pass",
        );
        assert.deepEqual(
          entries?.map(({ check }) => check),
          expected,
        );
        const cli = JSON.parse(execFileSync(bin, ["sources", id, "--json"], { cwd: app, encoding: "utf8" }));
        assert.equal(cli.reviewer, apiResult.reviewer);
        assert.deepEqual(cli.checks, apiResult.checks);
        assert.match(execFileSync(bin, ["sources", id], { cwd: app, encoding: "utf8" }), /Reviewer: ebb-gates@/);
        const requestId = 3 + index;
        session.write({
          jsonrpc: "2.0",
          id: requestId,
          method: "tools/call",
          params: { name: "sources_of", arguments: { ruleId: id } },
        });
        const response = (await session.waitForResponse(requestId)) as {
          result: { isError: boolean; content: { text: string }[] };
        };
        assert.equal(response.result.isError, false);
        const mcp = JSON.parse(response.result.content[0]!.text);
        assert.equal(mcp.reviewer, apiResult.reviewer);
        assert.deepEqual(mcp.checks, apiResult.checks);
      }
      const importedId = samples[0][1];
      const imported = registries()
        .flatMap(({ rules }) => rules)
        .find(({ id }) => id === importedId);
      assert.equal(imported?.provenance.method, "imported");
      assert.ok(imported);
      const version = "v0.4.7";
      assert.equal(packedMatch?.reviewedAt, imported.provenance.reviewedAt);
      session.write({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "check", arguments: { purl: imported.purl, version } },
      });
      const confidenceResponse = (await session.waitForResponse(5)) as {
        result: { isError: boolean; content: { text: string }[] };
      };
      assert.equal(confidenceResponse.result.isError, false);
      const { matches } = JSON.parse(confidenceResponse.result.content[0]!.text) as {
        matches: { ruleId: string; confidence: string; reviewer: string }[];
      };
      const findingFromMcp = matches.find(({ ruleId }) => ruleId === importedId);
      assert.equal(findingFromMcp?.confidence, "confirmed");
      assert.equal(findingFromMcp?.reviewer, imported.provenance.reviewer);
    } finally {
      await session?.dispose();
      child?.kill();
      rmSync(temp, { recursive: true, force: true });
    }
  });
});

test("the packed reader preserves the verdicts and evidence of all refresh paths", async () => {
  const temp = mkdtempSync(join(tmpdir(), "ebb-packed-refresh-"));
  try {
    const registry = registries().find(({ ecosystem }) => ecosystem === "npm")!;
    const day = "2026-12-09";
    const source = { title: "Recorded registry response", url: "https://example.com/current", accessedAt: day };
    const previous = {
      id: "npm.package.lifecycle-refresh-fixture",
      ecosystem: "npm",
      purl: "pkg:npm/lifecycle-refresh-fixture",
      vers: "vers:npm/>=1.0.0|<2.0.0",
      event: "scheduled-end-of-life",
      deadline: "2026-12-08",
      title: "Refresh fixture",
      summary: "Lifecycle notice from the recorded fixture.",
      severity: "low",
      provenance: { observedAt: day, reviewedAt: day, reviewer: gateVersion, method: "manual" },
      sources: [source],
    } as const;
    const transition = timeTransition(structuredClone(previous) as unknown as RegistryV2["rules"][number], day)!;
    const drift = {
      ...transition,
      id: "npm.package.lifecycle-drift-fixture",
      purl: "pkg:npm/lifecycle-drift-fixture",
      deadline: "2027-01-02",
    };
    const healed = { ...transition, id: "npm.package.lifecycle-heal-fixture", purl: "pkg:npm/lifecycle-heal-fixture" };
    const fixture = { ...registry, rules: [...registry.rules, transition, drift, healed] };
    const tarball = packRelease({ root: repoRoot, destination: temp, registries: new Map([["npm", fixture]]) });
    execFileSync("tar", ["-xf", join(temp, tarball.filename), "-C", temp]);
    const api = (await import(pathToFileURL(join(temp, "package", "dist", "src", "index.js")).href)) as {
      check: (purl: string, version: string) => CheckResult;
      sourcesOf: (id: string) => { sources: { url: string }[] };
    };
    assert.equal(api.check(transition.purl, "1.0.0").status, "end-of-life");
    assert.equal(api.check(transition.purl, "2.0.0").status, "ok");
    assert.equal(api.check(drift.purl, "1.0.0").matches[0]?.date, drift.deadline);
    assert.equal(api.sourcesOf(healed.id).sources[0]?.url, source.url);
    assert.equal(api.check("pkg:npm/lifecycle-retired-fixture", "1.0.0").status, "no-data");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

/** The tarball ships compact registries; this returns the decoded full form that consumers see through the API. */
function readInstalledRegistry(installed: string, ecosystem: string): RegistryV2 {
  const raw = JSON.parse(readFileSync(join(installed, "registry", `${ecosystem}.json`), "utf8")) as unknown;
  return decodeRegistry(raw) as RegistryV2;
}

describe("canonical and legacy PURLs in the packed package", () => {
  it("returns identical results for legacy and canonical keys and reads the compact registry", async () => {
    const temp = mkdtempSync(join(tmpdir(), "ebb-packed-identity-"));
    try {
      const tarball = packageTarball(repoRoot, temp);
      const app = join(temp, "app");
      mkdirSync(app);
      writeFileSync(join(app, "package.json"), '{"name":"ebb-identity-consumer","private":true,"type":"module"}\n');
      execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      const installed = join(app, "node_modules", "@velella", "ebb");
      const api = (await import(pathToFileURL(join(installed, "dist", "src", "index.js")).href)) as {
        check: (purl: string, version: string, asOf?: string) => CheckResult;
        rulesFor: typeof rulesFor;
      };
      const withoutVia = (result: CheckResult) => ({
        ...result,
        matches: result.matches.map(({ matchedVia: _matchedVia, ...match }) => match),
      });

      for (const [legacy, canonical, version, ecosystem] of [
        ["pkg:generic/nodejs", "pkg:github/nodejs/node", "20.18.0", "nodejs"],
        ["pkg:generic/python", "pkg:github/python/cpython", "3.10.19", "python"],
        ["pkg:generic/deno", "pkg:github/denoland/deno", "1.46.0", "deno"],
      ] as const) {
        const fromCanonical = api.check(canonical, version, "2026-12-14");
        const fromLegacy = api.check(legacy, version, "2026-12-14");
        assert.notEqual(fromCanonical.status, "ok", canonical);
        assert.ok(
          fromCanonical.matches.every(({ matchedVia }) => matchedVia === undefined),
          canonical,
        );
        assert.ok(
          fromLegacy.matches.length > 0 && fromLegacy.matches.every(({ matchedVia }) => matchedVia === "alias"),
        );
        assert.deepEqual(withoutVia(fromLegacy), withoutVia(fromCanonical), legacy);
        assert.ok(api.rulesFor(canonical).length > 0, canonical);
        assert.deepEqual(api.rulesFor(legacy), api.rulesFor(canonical), legacy);

        // The tarball carries the compact form; the data subpath still returns full rules with canonical keys.
        const packed = JSON.parse(readFileSync(join(installed, "registry", `${ecosystem}.json`), "utf8")) as {
          encoding?: string;
          strings?: string[];
        };
        assert.equal(packed.encoding, "ebb.registry.compact.v1", ecosystem);
        assert.ok(Array.isArray(packed.strings) && packed.strings.length > 0, ecosystem);
        const data = (await import(
          `${pathToFileURL(join(installed, "dist", "src", "data", "ecosystems", `${ecosystem}.js`)).href}`
        )) as {
          rules: { purl: string }[];
        };
        assert.ok(
          data.rules.some(({ purl }) => purl === canonical),
          canonical,
        );
        assert.ok(
          data.rules.every(({ purl }) => purl !== legacy),
          legacy,
        );
      }
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
});
