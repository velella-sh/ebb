import assert from "node:assert/strict";
import { test } from "node:test";

import { PACKAGIST_LIST_URL } from "../../tools/importers/packagist-list.js";
import { PHP_PACKAGE_CANDIDATES } from "../../tools/importers/php-candidates.js";
import {
  importAbandonedPackages,
  isComposerPackageName,
  metadataUrl,
  packagePageUrl,
  phpPackagistAbandonedImporter,
} from "../../tools/importers/php-2.js";
import { execute, runImporter } from "../../tools/importers/run.js";
import { ImporterError, type ImporterContext } from "../../tools/importers/types.js";

function context(
  flags: Record<string, unknown>,
  files: Record<string, unknown>,
  requested: string[] = [],
): ImporterContext {
  return {
    now: new Date("2026-12-05T12:00:00Z"),
    async fetchText(url, options) {
      assert.equal(options?.accept, "application/json");
      requested.push(url);
      if (url === PACKAGIST_LIST_URL) {
        return JSON.stringify({
          packages: Object.fromEntries(Object.entries(flags).map(([name, abandoned]) => [name, { abandoned }])),
        });
      }
      const content = files[url];
      if (content instanceof Error) throw content;
      assert.notEqual(content, undefined, `Unexpected metadata request: ${url}`);
      return JSON.stringify(content);
    },
  };
}

function metadata(name: string, ...flags: unknown[]) {
  return { packages: { [name]: flags.map((abandoned) => ({ abandoned })) } };
}

function importer(names: readonly string[]) {
  return {
    ...phpPackagistAbandonedImporter,
    import: (context: ImporterContext) => importAbandonedPackages(context, names),
  };
}

test("Composer candidates are sorted and validated in linear time", () => {
  assert.deepEqual([...PHP_PACKAGE_CANDIDATES], [...new Set(PHP_PACKAGE_CANDIDATES)].sort());
  for (const name of [...PHP_PACKAGE_CANDIDATES, "vendor-1/package_2", "vendor/package--name"]) {
    assert.equal(isComposerPackageName(name), true, name);
  }
  for (const name of [
    "vendor//name",
    "vendor/../name",
    "vendor/name-",
    "Vendor/name",
    "vendor/pa--_ckage",
    `vendor/${"a".repeat(10000)}!`,
  ]) {
    assert.equal(isComposerPackageName(name), false, name);
  }
});

test("replays live Packagist evidence as schema-valid, explicitly unreviewed drafts", async () => {
  const drafts = await execute(importer(PHP_PACKAGE_CANDIDATES), { replay: "tests/importers/recordings/php-2.json" });
  assert.equal(drafts.rules.length, 7);
  assert.deepEqual(drafts.notes, []);
  const swift = drafts.rules.find((rule) => rule.purl === "pkg:composer/swiftmailer/swiftmailer")!;
  assert.equal(swift.id, "php.package.swiftmailer.swiftmailer.abandoned");
  assert.equal(swift.vers, "vers:composer/*");
  assert.equal(
    swift.summary,
    "Packagist marks swiftmailer/swiftmailer as abandoned, and the author suggests using symfony/mailer instead.",
  );
  assert.equal(swift.event, "deprecated");
  assert.equal(swift.replacement, "symfony/mailer");
  assert.deepEqual(swift.replacements, [
    { name: "symfony/mailer", purl: "pkg:composer/symfony/mailer", kind: "successor" },
  ]);
  assert.equal(swift.confidence, "likely");
  assert.equal(swift.deadline, undefined);
  assert.equal(swift.provenance.reviewer, "ebb-importer");
  assert.deepEqual(
    swift.sources.map((source) => source.url),
    [packagePageUrl("swiftmailer/swiftmailer"), metadataUrl("swiftmailer/swiftmailer")],
  );
  assert.equal(
    swift.sources.some((source) => source.archiveUrl !== undefined),
    false,
  );
  const annotations = drafts.rules.find((rule) => rule.purl === "pkg:composer/doctrine/annotations")!;
  assert.equal(annotations.replacement, undefined);
  const checker = drafts.rules.find((rule) => rule.purl === "pkg:composer/sensiolabs/security-checker")!;
  assert.equal(checker.replacement, "https://github.com/fabpot/local-php-security-checker");
  assert.equal(checker.replacements, undefined);
});

test("looks up the index once and only confirms abandoned candidates", async () => {
  const requested: string[] = [];
  const file = metadataUrl("vendor/old");
  const source = context(
    { "vendor/old": "Symfony", "vendor/active": false },
    { [file]: metadata("vendor/old", "Symfony") },
    requested,
  );
  const drafts = await runImporter(importer(["vendor/active", "vendor/old", "vendor/old", "vendor/unknown"]), source);
  assert.deepEqual(requested, [PACKAGIST_LIST_URL, file]);
  assert.equal(drafts.rules[0]?.replacement, "Symfony");
  assert.equal(drafts.rules[0]?.replacements, undefined);
});

test("skips missing or contradictory metadata but propagates registry service failure", async () => {
  const names = ["vendor/active", "vendor/conflict", "vendor/mismatch", "vendor/missing"];
  const flags = Object.fromEntries(names.map((name) => [name, true]));
  const files = {
    [metadataUrl("vendor/active")]: metadata("vendor/active", false),
    [metadataUrl("vendor/conflict")]: metadata("vendor/conflict", true, "vendor/new"),
    [metadataUrl("vendor/mismatch")]: metadata("vendor/mismatch", "vendor/new"),
    [metadataUrl("vendor/missing")]: new ImporterError("GET metadata failed: HTTP 404"),
  };
  const skipped = await runImporter(importer(names), context(flags, files));
  assert.deepEqual(skipped.rules, []);
  assert.deepEqual(skipped.notes, [
    "Skipped vendor/active: Composer metadata does not confirm the index flag.",
    "Skipped vendor/conflict: versions disagree about the abandoned flag.",
    "Skipped vendor/mismatch: Composer metadata and the package list disagree about the abandoned flag.",
    "Skipped vendor/missing: not found on Packagist.",
  ]);
  await assert.rejects(
    runImporter(
      importer(["vendor/missing"]),
      context(flags, {
        [metadataUrl("vendor/missing")]: new ImporterError("GET metadata failed: HTTP 503"),
      }),
    ),
    /HTTP 503/,
  );
});

test("the full Packagist importer checks packages outside the rank and enforces the download floor", async () => {
  const { fullPackagistImporter } = await import("../../tools/importers/php-2.js");
  const { PACKAGIST_DOWNLOAD_FLOOR, PACKAGIST_LIST_URL } = await import("../../tools/importers/packagist-list.js");
  const calls: string[] = [];
  const result = await fullPackagistImporter.import({
    now: new Date("2026-12-09"),
    async fetchText(url) {
      calls.push(url);
      if (url === PACKAGIST_LIST_URL)
        return JSON.stringify({
          packages: {
            "fixtures/outside": { abandoned: true },
            "fixtures/below": { abandoned: true },
            "fixtures/active": {},
          },
        });
      if (url.endsWith("/stats.json"))
        return JSON.stringify({
          downloads: { total: PACKAGIST_DOWNLOAD_FLOOR - Number(url.includes("/below/")) },
        });
      if (url.endsWith("/outside.json"))
        return JSON.stringify({
          packages: { "fixtures/outside": [{ version: "1.0.0", abandoned: true }] },
        });
      throw new Error(`Unexpected request: ${url}`);
    },
  });
  assert.deepEqual(
    result.rules.map(({ purl }) => purl),
    ["pkg:composer/fixtures/outside"],
  );
  assert.ok(calls.every((url) => !url.includes("/active") && !url.endsWith("/below.json")));
});
