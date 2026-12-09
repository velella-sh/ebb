import assert from "node:assert/strict";
import { test } from "node:test";
import { npmReplacement, replacementMention } from "../../tools/importers/npm-replacement.js";
import { registryUrl } from "../../tools/importers/npm.js";
import { ImporterError } from "../../tools/importers/types.js";

test("maps actual publisher language from npm without inferring replacements from names", () => {
  assert.deepEqual(
    replacementMention("package has been renamed to acorn-import-attributes", "acorn-import-assertions"),
    {
      name: "acorn-import-attributes",
      kind: "successor",
    },
  );
  assert.deepEqual(
    replacementMention(
      "Moved to @todoist/sdk. Replace @doist/todoist-sdk with @todoist/sdk in your dependencies and imports.",
      "@doist/todoist-sdk",
    ),
    { name: "@todoist/sdk", kind: "successor" },
  );
  assert.deepEqual(replacementMention("Use @eslint/config-array instead", "@humanwhocodes/config-array"), {
    name: "@eslint/config-array",
    kind: "alternative",
  });
  assert.deepEqual(replacementMention("Please use @jridgewell/sourcemap-codec instead", "sourcemap-codec"), {
    name: "@jridgewell/sourcemap-codec",
    kind: "alternative",
  });
  assert.deepEqual(
    replacementMention(
      "This is a stub types definition. glob provides its own type definitions, so you do not need this installed.",
      "@types/glob",
    ),
    {
      name: "glob",
      kind: "alternative",
    },
  );
  assert.equal(replacementMention("Use your platform's native DOMException instead", "node-domexception"), undefined);
  assert.equal(replacementMention("Please use native fetch", "old-fetch"), undefined);
  assert.equal(replacementMention("Please use the browser's implementation", "shim"), undefined);
  assert.equal(replacementMention("Looks like replacement-for-old-name", "old-name"), undefined);
});

test("validates the target latest manifest, rejected candidates and upstream outages", async () => {
  const reads: string[] = [];
  const context = {
    now: new Date("2026-12-05"),
    async fetchText(url: string) {
      reads.push(url);
      if (url === registryUrl("absent")) throw new ImporterError("HTTP 404");
      if (url === registryUrl("outage")) throw new ImporterError("HTTP 503");
      const name = url === registryUrl("deprecated-target") ? "deprecated-target" : "@eslint/config-array";
      return JSON.stringify({
        name,
        version: "1.2.3",
        ...(name === "deprecated-target" ? { deprecated: "gone" } : {}),
      });
    },
  };
  const message = "Use @eslint/config-array instead";
  assert.deepEqual(await npmReplacement(context, message, "@humanwhocodes/config-array"), {
    purl: "pkg:npm/%40eslint/config-array",
    name: "@eslint/config-array",
    kind: "alternative",
    vers: "vers:npm/1.2.3",
    note: message,
  });
  assert.equal(await npmReplacement(context, "Use absent instead", "old"), undefined);
  assert.equal(await npmReplacement(context, "Use deprecated-target instead", "old"), undefined);
  await assert.rejects(npmReplacement(context, "Use outage instead", "old"), /503/u);
  assert.equal(reads.length, 4);
});
