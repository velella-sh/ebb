import assert from "node:assert/strict";
import { test } from "node:test";
import { createArchivedActionsImporter, declaredSuccessor } from "../../tools/importers/actions-archived.js";
import { execute, runImporter } from "../../tools/importers/run.js";
import { DRAFT_REVIEWER, ImporterError } from "../../tools/importers/types.js";

test("records an archived flag, a sole owner-approved successor, and omission of an active Action", async () => {
  const importer = createArchivedActionsImporter(async () => [
    "actions-rs/toolchain",
    "actions/checkout",
    "actions/upload-release-asset",
  ]);
  const { rules } = await execute(importer, { replay: "tests/importers/recordings/actions-archived.json" });
  assert.deepEqual(
    rules.map(({ purl }) => purl),
    ["pkg:github/actions-rs/toolchain", "pkg:github/actions/upload-release-asset"],
  );
  assert.ok(rules.every((rule) => rule.event === "end-of-life" && rule.deadline === undefined));
  assert.ok(rules.every((rule) => rule.provenance.reviewer === DRAFT_REVIEWER));
  assert.equal(rules[0]?.replacements, undefined);
  assert.equal(rules[0]?.noDeadline?.source, "https://api.github.com/repos/actions-rs/toolchain");
  assert.ok(rules[0]?.confidenceNote);
  assert.equal(rules[0]?.sources[1]?.url, "https://api.github.com/repos/actions-rs/toolchain");
  assert.equal(rules[1]?.replacements?.[0]?.purl, "pkg:github/softprops/action-gh-release");
  assert.equal(rules[1]?.replacements?.[0]?.kind, "successor");
});

test("treats unrelated links, later examples and multiple suggested Actions as insufficient", () => {
  assert.equal(declaredSuccessor("# Name\nAn [example](https://github.com/owner/example)."), undefined);
  assert.equal(declaredSuccessor("# Name\n\n## Usage\nPlease use `owner/example` instead."), undefined);
  assert.equal(declaredSuccessor("# Name\nUse `owner/one` or `owner/two` instead."), undefined);
  assert.equal(declaredSuccessor("# Name\nReplaced by `owner/replacement`."), "owner/replacement");
});

test("uses public REST metadata and only checks root manifests for archived repositories when GraphQL is unavailable", async () => {
  const active = "owner/live";
  const archived = "owner/archived";
  const attempted: string[] = [];
  const importer = createArchivedActionsImporter(async () => [active, archived]);
  const drafts = await runImporter(importer, {
    now: new Date("2026-12-09T12:00:00Z"),
    async fetchText(url) {
      const path = new URL(url).pathname;
      attempted.push(path);
      if (path === "/graphql") {
        return JSON.stringify({
          data: null,
          errors: [{ type: "FORBIDDEN", message: "Resource not accessible by integration" }],
        });
      }
      for (const name of [active, archived]) {
        if (path === `/repos/${name}`) {
          return JSON.stringify({ full_name: name, archived: name === archived, default_branch: "main" });
        }
      }
      if (path === `/repos/${archived}/contents/action.yaml`) return JSON.stringify({ type: "file" });
      if (path.startsWith(`/repos/${archived}/`)) throw new ImporterError(`GET ${url} failed: HTTP 404`);
      throw new Error(`Unexpected request ${url}`);
    },
  });
  assert.deepEqual(
    drafts.rules.map(({ purl }) => purl),
    [`pkg:github/${archived}`],
  );
  assert.ok(attempted.includes(`/repos/${archived}/contents/action.yml`));
  assert.ok(attempted.includes(`/repos/${archived}/contents/action.yaml`));
  assert.ok(!attempted.some((path) => path.startsWith(`/repos/${active}/contents/`)));
});
