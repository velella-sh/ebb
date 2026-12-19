import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { createEbb } from "../../src/create.js";
import { REGISTRY_V2_SCHEMA_VERSION, validateRegistryV2 } from "../../src/registry.js";
import { versContains } from "../../src/vers.js";
import { containerTagsCoverage } from "../../tools/coverage/container-tags.js";
import { historicalTagEvidence, readContainerTagHistory } from "../../tools/importers/container-tag-history.js";
import {
  containerTagReviewState,
  containerTagsImporter,
  draftEndedImageLines,
  endedImageLines,
  libraryBlob,
  observedTags,
  readContainerTagInputs,
  type ImageTagSnapshot,
} from "../../tools/importers/container-tags.js";
import { readRecording } from "../../tools/importers/recording.js";
import { runImporter } from "../../tools/importers/run.js";

const path = "tools/importers/selection/official-image-tags.json";
const inputs = await readContainerTagInputs();
const current = JSON.parse(await readFile(path, "utf8")) as ImageTagSnapshot;
const recording = await readRecording("tests/importers/recordings/container-tags.json");

function observed(name: string, historical = false): ImageTagSnapshot {
  const recordings = recording.responses.filter(({ url }) => url.endsWith(`/library/${name}`));
  const response = historical ? recordings.at(-1) : recordings[0];
  assert.ok(response?.body);
  return {
    commit: response.url.split("/").at(-3)!,
    observedAt: current.observedAt,
    files: [{ name, blob: libraryBlob(response.body), tags: observedTags(response.body, name) }],
    notes: [],
  };
}

test("groups real official tags by version, including shared tags and variant suffixes", () => {
  for (const [image, tag, version, historical] of [
    ["php", "7.4-apache", "7.4.33", true],
    ["tomcat", "8.5-jdk21-temurin-jammy", "8.5.98", true],
    ["golang", "1.21", "1.21.6", true],
    ["nginx", "1.31-alpine3.24", "1.31.10", false],
  ] as const) {
    const { tags } = observed(image, historical).files[0]!;
    assert.deepEqual(
      tags.find((entry) => entry.tag === tag),
      { tag, version },
    );
    assert.ok(!tags.some((entry) => entry.tag === "latest"));
  }
  for (const name of ["php", "tomcat"]) {
    assert.deepEqual(
      observed(name).files[0],
      current.files.find((file) => file.name === name),
    );
  }
  assert.ok(current.files.find(({ name }) => name === "postgres")?.tags.some(({ version }) => version === "19.0.0"));
});

test("ambiguous aliases, distro-only names, prereleases and an unversioned tag contribute no claims", () => {
  const text =
    "Maintainers: Docker\n\nTags: 1.2.3-alpine, 1.2-variant, alpine, latest, 1.2.3-rc1\nSharedTags: 1.2\n\nTags: 1.2.4-bookworm\nSharedTags: 1.2\n";
  assert.deepEqual(
    observedTags(text, "test").map(({ tag }) => tag),
    ["1.2-variant", "1.2.3-alpine", "1.2.4-bookworm"],
  );
  const temurin = "Maintainers: Docker\n\nTags: 25.0.3_9-jdk, 25.0.3-jdk, 25-jdk, latest\n";
  assert.deepEqual(observedTags(temurin, "eclipse-temurin"), [
    { tag: "25-jdk", version: "25.0.3" },
    { tag: "25.0.3-jdk", version: "25.0.3" },
  ]);
});

test("historical pinned aliases replay PHP, Tomcat and Go lifecycle rules in an isolated registry", async () => {
  for (const [name, tag, miss, deadline, event] of [
    ["php", "7.4-apache", "8.6.0", "2022-11-28", "end-of-life"],
    ["tomcat", "8.5", "11.0.29", "2024-03-31", "end-of-life"],
    ["golang", "1.21", "1.27.4", "2024-08-13", "end-of-support"],
  ] as const) {
    const snapshot = observed(name, true);
    const allLines = endedImageLines(snapshot, inputs.mappings, inputs.rules);
    const line = allLines.find(({ tags }) => tags.some((entry) => entry.tag === tag));
    assert.equal(line?.claim.deadline, deadline);
    assert.equal(line.claim.event, event);
    const output = draftEndedImageLines(snapshot, [line], []);
    const draft = await runImporter(
      {
        id: "container-tags",
        ecosystem: "container",
        description: "Replay",
        sources: [],
        async import() {
          return output;
        },
      },
      {
        now: new Date("2026-12-05T12:00:00Z"),
        async fetchText() {
          throw new Error("offline fixture");
        },
      },
    );
    const registry = validateRegistryV2({
      schemaVersion: REGISTRY_V2_SCHEMA_VERSION,
      ecosystem: "container",
      rules: draft.rules,
    });
    const [rule] = registry.rules;
    assert.equal(rule?.deadline, deadline);
    assert.equal(rule.provenance.reviewer, "ebb-importer");
    assert.equal(rule.sources[0]?.url, line.source.url);
    assert.match(rule.sources[1]?.url ?? "", new RegExp(snapshot.commit));
    assert.ok(versContains(rule.vers, tag));
    assert.ok(!versContains(rule.vers, miss));
    const isolated = createEbb({ ecosystems: [registry] });
    assert.equal(isolated.check(rule.purl, tag).status, event === "end-of-support" ? "unsupported" : "end-of-life");
    assert.equal(isolated.rulesFor(rule.purl)[0]?.sources?.[0]?.url, line.source.url);
    assert.equal(isolated.check(rule.purl, miss).status, "ok");
    if (name === "golang") {
      const existing = draftEndedImageLines(snapshot, [line], inputs.rules);
      assert.deepEqual(existing.rules, []);
      assert.match(existing.notes.join("\n"), /disagrees with go\.runtime\./);
    }
  }
});

test("committed coverage matches the current pin and makes no historical tag claims", async () => {
  const report = containerTagsCoverage(inputs.selection, current, inputs.mappings, inputs.rules);
  assert.equal(report.officialImages, 141);
  assert.equal(report.withVendorPolicy, 27);
  assert.equal(report.withRules, 21);
  assert.equal(report.endedLinesWithDeclaredTags, 0);
  assert.deepEqual(report.endedLinesMissingRules, []);
  const history = historicalTagEvidence(await readContainerTagHistory(), inputs.mappings, inputs.rules);
  const cli = (...args: string[]) =>
    execFileSync(process.execPath, ["dist/tools/coverage/container-tags.js", ...args], { encoding: "utf8" });
  assert.equal(cli(), await readFile("metrics/coverage/container-tags.json", "utf8"));
  const drafts = JSON.parse(cli("--drafts")) as { rules: Array<{ id: string; vers: string }> };
  assert.deepEqual(
    drafts.rules.map(({ id, vers }) => [id, vers]).sort(),
    history.drafts.rules.map(({ id, vers }) => [id, vers]).sort(),
  );
  assert.throws(
    () =>
      containerTagsCoverage(
        inputs.selection,
        { ...current, files: current.files.slice(1) },
        inputs.mappings,
        inputs.rules,
      ),
    /snapshot/,
  );
});

test("weekly review state tracks tag and linked-rule changes without retrieval metadata churn", () => {
  const { mappings, rules } = inputs;
  const before = containerTagReviewState(current, mappings, rules);
  const later = { ...current, observedAt: "2026-12-12", commit: "a".repeat(40) };
  assert.equal(containerTagReviewState(later, mappings, rules), before);
  const changedTags = { ...later, files: later.files.slice(1) };
  assert.notEqual(containerTagReviewState(changedTags, mappings, rules), before);

  const linkedId = mappings.php!.ruleIds[0];
  const changedRules = rules.map((rule) => (rule.id === linkedId ? { ...rule, deadline: "2026-12-01" } : rule));
  assert.notEqual(containerTagReviewState(later, mappings, changedRules), before);
});

test("live drafts reuse vendor captures and pin the Docker file at the observed commit", async () => {
  const {
    commit,
    files: [file],
  } = observed("php", true);
  const response = recording.responses.find(({ url }) => url.includes(`${commit}/library/php`));
  assert.ok(file && response?.body);
  const output = await runImporter(containerTagsImporter, {
    now: new Date("2026-12-05T12:00:00Z"),
    async fetchText(url) {
      if (url.endsWith("/commits/master"))
        return JSON.stringify({ sha: commit, commit: { committer: { date: "2022-11-26T12:00:00Z" } } });
      if (url.includes("/git/trees/"))
        return JSON.stringify({ tree: [{ type: "blob", path: "library/php", sha: file.blob }] });
      if (url === response.url) return response.body!;
      if (url === "https://www.php.net/eol.php") return "PHP unsupported branches";
      throw new Error(`Unexpected URL: ${url}`);
    },
  });
  const rule = output.rules.find(({ id }) => id === "container.php.tags-7.4");
  assert.ok(rule);
  assert.match(rule.sources[0]?.archiveUrl ?? "", /^https:\/\/web\.archive\.org/);
  assert.equal(rule.sources[1]?.archiveUrl, response.url);
  assert.equal(rule.sources[1]?.archivedAt, "2022-11-26");
});

test("historical review drafts preserve archived line-scoped aliases and record the Go conflict", async () => {
  const selected = await readContainerTagHistory();
  const evidence = historicalTagEvidence(selected, inputs.mappings, inputs.rules);
  const output = await runImporter(
    {
      id: "container-tags",
      ecosystem: "container",
      description: "Replay historical review evidence",
      sources: [],
      async import() {
        return evidence.drafts;
      },
    },
    {
      now: new Date("2026-12-05T12:00:00Z"),
      async fetchText() {
        throw new Error("offline fixture");
      },
    },
  );
  assert.equal(
    await readFile("tests/fixtures/importer-reviews/container-tags.json", "utf8"),
    `${JSON.stringify(output, null, 2)}\n`,
  );
  assert.equal(evidence.observations.length, 6);
  assert.equal(output.rules.length, 5);
  assert.match(output.notes.join("\n"), /golang:1.21: existing container.golang.*disagrees/);

  const registry = validateRegistryV2({
    schemaVersion: REGISTRY_V2_SCHEMA_VERSION,
    ecosystem: "container",
    rules: output.rules,
  });
  const reader = createEbb({ ecosystems: [registry] });
  for (const [image, tag, variant, deadline] of [
    ["php", "7.4", "7.4-apache", "2022-11-28"],
    ["php", "8.0.30", "8.0.30-apache", "2023-11-26"],
    ["php", "8.1", "8.1-apache", "2025-12-31"],
    ["tomcat", "8.5", "8.5-jdk17-temurin-jammy", "2024-03-31"],
    ["tomcat", "10.0.27", "10.0.27-jdk17-temurin-jammy", "2022-10-31"],
  ] as const) {
    const purl = `pkg:docker/library/${image}`;
    const rule = reader.rulesFor(purl).find(({ vers }) => versContains(vers, tag));
    assert.equal(rule?.deadline, deadline);
    assert.equal(rule?.provenance.reviewer, "ebb-importer");
    assert.equal(rule?.confidence, "likely");
    assert.match(rule?.sources[0]?.archiveUrl ?? "", /^https:\/\/web\.archive\.org/);
    assert.match(rule?.sources[1]?.archiveUrl ?? "", /^https:\/\/raw\.githubusercontent\.com/);
    assert.equal(reader.check(purl, variant).status, "end-of-life");
    assert.throws(() => reader.check(purl, "latest"), /Invalid semver/);
    assert.equal(reader.check(purl, "8").status, "ok");
  }
  for (const [image, tag] of [
    ["php", "8-apache"],
    ["php", "8.0-apache"],
    ["tomcat", "10-jdk17"],
    ["tomcat", "10.0-jdk17"],
  ]) {
    assert.equal(reader.check(`pkg:docker/library/${image}`, tag).status, "ok");
  }
  selected[0]!.snapshot.files[0]!.tags.push({ tag: "7", version: "7.4.33" });
  assert.throws(() => historicalTagEvidence(selected, inputs.mappings, inputs.rules), /Invalid historical/);
});
