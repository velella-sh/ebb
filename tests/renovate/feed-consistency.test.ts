import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createEbb } from "../../src/create.js";
import { supportedVersions } from "../../src/pick-version.js";
import { purlIdentity } from "../../src/purl.js";
import { validateRegistryV2, type RegistryV2Rule } from "../../src/registry.js";
import { parseVers } from "../../src/vers.js";
import { writeRenovateFeeds } from "../../tools/static-api/renovate.js";

const asOf = "2026-12-05";
const endedEvents = new Set(["deprecated", "end-of-life", "unsupported", "removed"]);

test("all generated Renovate feeds agree with the lifecycle matches for their named release lines", async () => {
  const rules: RegistryV2Rule[] = [];
  for (const name of await readdir("registry")) {
    if (!name.endsWith(".json")) continue;
    const document = JSON.parse(await readFile(join("registry", name), "utf8"));
    if (document.schemaVersion === "ebb.registry.v2") rules.push(...validateRegistryV2(document).rules);
  }
  const byIdentity = new Map<string, RegistryV2Rule[]>();
  for (const rule of rules) {
    const identity = purlIdentity(rule.purl);
    const group = byIdentity.get(identity) ?? [];
    group.push(rule);
    byIdentity.set(identity, group);
  }
  const client = createEbb({ ecosystems: [rules], asOf });
  const outDir = await mkdtemp(join(tmpdir(), "ebb-renovate-consistency-"));
  try {
    const { feeds } = await writeRenovateFeeds({
      outDir,
      rules,
      baseUrl: "https://velella.sh/ebb/api/v1",
      createdAt: `${asOf}T00:00:00Z`,
    });
    const expectedPaths = new Set<string>();
    for (const [identity, feed] of feeds) {
      const report = supportedVersions(identity, { asOf, rules: byIdentity.get(identity) });
      const body = await readFile(join(outDir, feed.path), "utf8");
      const { releases } = JSON.parse(body) as { releases: { version: string; isDeprecated: boolean }[] };
      assert.deepEqual(
        releases.map((release) => release.version),
        report.lines.map((line) => line.id),
        identity,
      );
      for (const [index, release] of releases.entries()) {
        const line = report.lines[index];
        assert.ok(line);
        const lower = parseVers(line.vers).constraints.find(({ comparator }) => comparator === ">=");
        const result = client.check(identity, lower?.version ?? "1.0.0");
        const evidence = result.matches.find(({ ruleId }) => ruleId === line.ruleId);
        const description = `${identity} ${release.version} (${line.ruleId})`;
        assert.ok(evidence, description);
        // A release-line feed uses the selected line rule. A separate broad EOL rule can coexist
        // with active extended support, and a snapshot preserves scheduled events after their day.
        const retired = evidence.date ? evidence.date <= asOf : endedEvents.has(evidence.event);
        assert.equal(release.isDeprecated, retired, description);
      }
      expectedPaths.add(feed.path);
      const alias = feed.path.includes("/@")
        ? feed.path.replace("/@", "/%40")
        : feed.path.includes("/library/")
          ? feed.path.replace("/library/", "/")
          : undefined;
      if (alias) {
        expectedPaths.add(alias);
        assert.equal(await readFile(join(outDir, alias), "utf8"), body, alias);
      }
    }
    const written = await readdir(outDir, { recursive: true, withFileTypes: true });
    assert.deepEqual(
      new Set(
        written
          .filter((entry) => entry.isFile())
          .map((entry) => join(entry.parentPath, entry.name).slice(outDir.length + 1)),
      ),
      expectedPaths,
    );
    assert.ok(feeds.size > 250);
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});
