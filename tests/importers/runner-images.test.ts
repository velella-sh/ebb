import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  createRunnerImagesImporter,
  parseImageTable,
  parseLongDate,
  runnerImagesImporter,
  runnerRetirementDate,
  RUNNER_IMAGES_README_URL,
} from "../../tools/importers/runner-images.js";
import { execute, runImporter } from "../../tools/importers/run.js";
import { ImporterError, type ImporterContext } from "../../tools/importers/types.js";

const recorded = "tests/importers/recordings/runner-images.json";
const actualRetirements = "tests/fixtures/archived-actions/runner-image-retirements.json";

const readme = (rows: string[]) =>
  `# runner-images\n\n## Available Images\n| Image | Architecture | YAML Label |\n| ---|---|---|\n${rows.join("\n")}\n\n### Label scheme\n`;
const row = (image: string, label: string, issue?: number, badge = "deprecated") =>
  `| ${image}${issue ? ` [![${badge}](https://img.shields.io/badge/${badge}-E5534B)](https://github.com/actions/runner-images/issues/${issue})` : ""} | x64 | \`${label}\` |`;
const importer = createRunnerImagesImporter([]);

test("drafts each recorded GitHub runner label with an inclusive removal date and one stable ID", async () => {
  const before = await execute(importer, { replay: recorded, now: "2026-11-01" });
  const after = await execute(importer, { replay: recorded, now: "2026-11-02" });
  assert.equal(before.ecosystem, "github-actions");
  assert.deepEqual(
    before.rules.map(({ purl }) => purl),
    ["macos-14", "macos-14-large", "macos-14-xlarge"].map((label) => `pkg:generic/github-runner/${label}`),
  );
  for (const [index, rule] of before.rules.entries()) {
    assert.equal(rule.event, "scheduled-end-of-life");
    assert.equal(rule.severity, "low");
    assert.equal(rule.deadline, "2026-11-02");
    assert.equal(rule.sources[0]!.url, "https://github.com/actions/runner-images/issues/13518");
    assert.equal(after.rules[index]!.event, "removed");
    assert.equal(after.rules[index]!.id, rule.id);
  }
  assert.deepEqual(before.notes, []);
});

test("replays live retirement announcements for an absent historical label, one changed provider date, and a future label", async () => {
  const drafts = await execute(runnerImagesImporter, { replay: actualRetirements, now: "2026-12-05" });
  const byId = new Map(drafts.rules.map((rule) => [rule.purl, rule]));
  assert.equal(byId.get("pkg:generic/github-runner/ubuntu-20.04")?.deadline, "2025-04-15");
  assert.equal(byId.get("pkg:generic/github-runner/macos-13")?.deadline, "2025-12-08");
  const mac11 = byId.get("pkg:generic/github-runner/macos-11");
  assert.equal(mac11?.deadline, "2024-06-28");
  assert.ok(mac11.sources.some(({ url }) => url.startsWith("https://github.blog/changelog/2024-05-20-")));
  const ubuntu18 = byId.get("pkg:generic/github-runner/ubuntu-18.04");
  assert.equal(ubuntu18?.deadline, "2023-04-03");
  assert.ok(ubuntu18.sources.some(({ url }) => url.endsWith("#issuecomment-1494311734")));
  assert.equal(byId.get("pkg:generic/github-runner/macos-14")?.deadline, "2026-11-02");
  assert.deepEqual(
    byId.get("pkg:generic/github-runner/macos-13")?.replacements?.map(({ name, kind }) => `${kind} ${name}`),
    ["successor macos-latest", "successor macos-15", "alternative macos-15-intel"],
  );
  assert.equal(byId.get("pkg:generic/github-runner/macos-15")?.event, "scheduled-end-of-life");
  assert.deepEqual(
    byId.get("pkg:generic/github-runner/macos-15")?.replacements?.map(({ name, kind }) => `${kind} ${name}`),
    ["successor macos-26", "successor macos-latest", "alternative xcode-27"],
  );
  assert.equal(byId.get("pkg:generic/github-runner/macos-15-intel")?.replacements, undefined);
  assert.equal(byId.get("pkg:generic/github-runner/macos-15")?.deadline, "2027-11-29");
});

test("reads reported labels, excludes misleading preview badges and rejects invalid calendar days", async () => {
  const text = await readFile(recorded, "utf8");
  const actual = (JSON.parse(text) as { responses: { url: string; body: string }[] }).responses.find(
    (response) => response.url === RUNNER_IMAGES_README_URL,
  )!.body;
  const rows = parseImageTable(actual);
  assert.ok(rows.length >= 10);
  assert.ok(rows.find((entry) => entry.image === "Ubuntu 24.04")!.labels.includes("ubuntu-latest"));
  assert.equal(parseImageTable(readme([row("Xcode 27", "xcode-27", 14404, "preview")]))[0]?.issue, undefined);
  assert.equal(parseLongDate("November 2nd, 2026"), "2026-11-02");
  assert.equal(parseLongDate("February 30th, 2026"), undefined);
  assert.equal(runnerRetirementDate("### Target date\nDeprecation: November 2, 2026\n"), undefined);
  assert.equal(runnerRetirementDate("### Target date\nAzure DevOps: November 2, 2026\n"), undefined);
  assert.equal(
    runnerRetirementDate("### Target date\nRetirement: November 2, 2026\nRetirement: November 3, 2026\n"),
    undefined,
  );
});

test("retirement importer reports unsupported platforms and ignores moving aliases", async () => {
  const context: ImporterContext = {
    now: new Date("2026-12-05T00:00:00Z"),
    async fetchText(url) {
      if (url === RUNNER_IMAGES_README_URL) {
        return readme([row("Ubuntu 22.04", "ubuntu-22.04", 5), row("Ubuntu latest", "ubuntu-latest", 5)]);
      }
      return JSON.stringify({
        number: 5,
        title: "Ubuntu 22 retirement",
        body: "### Target date\nRetirement: October 3, 2027\n### Platforms affected\n- [x] Azure DevOps",
      });
    },
  };
  const draft = await runImporter(importer, context);
  assert.deepEqual(draft.rules, []);
  assert.deepEqual(draft.notes, [
    "ubuntu-22.04 (#5): The announcement does not verify GitHub Actions as an affected platform.",
  ]);
});

test("an inaccessible announcement is not an unannounced retirement", async () => {
  await assert.rejects(
    runImporter(importer, {
      now: new Date("2026-12-05T00:00:00Z"),
      async fetchText(url) {
        if (url === RUNNER_IMAGES_README_URL) return readme([row("Ubuntu 22.04", "ubuntu-22.04", 5)]);
        throw new ImporterError("HTTP 403");
      },
    }),
    /HTTP 403/,
  );
});

test("runner replacements are single hosted labels that a workflow can be rewritten to", () => {
  const { rules } = JSON.parse(readFileSync("registry/github-actions.json", "utf8")) as {
    rules: { id: string; replacement?: string }[];
  };
  const moves = rules.filter((rule) => rule.id.startsWith("github-actions.runner.") && rule.replacement);
  assert.ok(moves.length > 0);
  for (const { id, replacement } of moves)
    assert.match(replacement!, /^(ubuntu|windows|macos)-[a-z0-9.-]*[a-z0-9]( or later)?$/u, id);
});
