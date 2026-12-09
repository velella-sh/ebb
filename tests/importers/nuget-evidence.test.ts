import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { validateRegistryV2 } from "../../src/registry.js";
import { deprecatedRanges, nugetVersions } from "../../tools/importers/nuget-deprecation.js";
import type { NuGetObservationSample } from "../../tools/importers/nuget-deprecation.js";

interface PackageEvidence {
  package: string;
  capturedAt: string;
  responses: { url: string; observedBodySha256: string; response: unknown }[];
}

test("archived NuGet registration evidence replays all observed deprecation ranges", async () => {
  const sample = JSON.parse(
    await readFile("metrics/coverage/nuget-deprecated-observations.json", "utf8"),
  ) as NuGetObservationSample;
  const observed = sample.observations.filter(({ ranges }) => ranges.length);
  assert.ok(observed.length >= 200);
  for (const { id, ranges } of observed) {
    const path = `importer-evidence/nuget/${sample.selectionDate}/${id.toLowerCase()}.json`;
    const evidence = JSON.parse(await readFile(path, "utf8")) as PackageEvidence;
    assert.equal(evidence.package, id);
    assert.equal(evidence.capturedAt, sample.selectionDate);
    const responses = new Map(
      evidence.responses.map(({ url, response, observedBodySha256 }) => {
        assert.match(observedBodySha256, /^[a-f0-9]{64}$/u);
        assert.match(url, /^https:\/\/api\.nuget\.org\/v3\/registration5-gz-semver2\//u);
        return [url, response];
      }),
    );
    const replayed = await nugetVersions(
      {
        now: new Date(`${evidence.capturedAt}T00:00:00Z`),
        async fetchText(url) {
          assert.ok(responses.has(url), `Missing archived response for ${url}`);
          return JSON.stringify(responses.get(url));
        },
      },
      id,
    );
    assert.deepEqual(
      deprecatedRanges(replayed).map(({ reasons, alternatePackage, versions }) => ({
        reasons,
        ...(alternatePackage ? { alternatePackage } : {}),
        versions,
      })),
      ranges,
      id,
    );
  }
});

test("published NuGet capture links name the matching package evidence", async () => {
  const { rules } = validateRegistryV2(await readFile("registry/dotnet.json", "utf8"));
  const { captures } = JSON.parse(await readFile("tools/rule-checks/evidence.json", "utf8")) as {
    captures: { url: string; sha256: string }[];
  };
  const capturesByUrl = new Map(captures.map((capture) => [capture.url, capture]));
  const archivePrefix = "https://raw.githubusercontent.com/velella-sh/ebb/";
  const checked = new Set<string>();
  for (const rule of rules) {
    for (const source of rule.sources.filter(({ archiveUrl }) => archiveUrl?.startsWith(archivePrefix))) {
      const path = source.archiveUrl!.slice(archivePrefix.length + 41);
      if (path.startsWith("importer-evidence/registries-rest/")) {
        const response = await readFile(path);
        assert.equal(path.split("/").at(-1), createHash("sha256").update(response).digest("hex"));
        continue;
      }
      const packageId = new URL(source.url).pathname.split("/")[3];
      const key = `${path}:${source.url}`;
      if (checked.has(key)) continue;
      checked.add(key);
      if (path.startsWith("importer-evidence/reverify/")) {
        const body = await readFile(path);
        const digest = createHash("sha256").update(body).digest("hex");
        assert.equal(path, `importer-evidence/reverify/${source.archivedAt}/${digest}.snapshot`);
        assert.equal(capturesByUrl.get(source.archiveUrl!)?.sha256, digest, key);
        assert.equal(capturesByUrl.get(source.url)?.sha256, digest, key);
        continue;
      }
      assert.equal(path, `importer-evidence/nuget/${source.archivedAt}/${packageId}.json`);
      const archived = JSON.parse(await readFile(path, "utf8")) as PackageEvidence;
      assert.ok(
        archived.responses.some(({ url }) => url === source.url),
        key,
      );
    }
  }
  assert.ok(checked.size >= 200);
});
