import assert from "node:assert/strict";
import { test } from "node:test";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { PACKAGIST_LIST_URL, readPackagistIndex, replacementKind } from "../../tools/importers/packagist-list.js";

test("reads the trimmed list in one request and distinguishes registry packages, URLs and text", async () => {
  const replay = replayContext(await readRecording("tests/importers/recordings/packagist-list.json"));
  let reads = 0;
  const index = await readPackagistIndex({
    now: replay.now,
    async fetchText(url, options) {
      assert.equal(url, PACKAGIST_LIST_URL);
      reads++;
      return replay.fetchText(url, options);
    },
  });
  assert.equal(reads, 1);
  assert.equal(index.get("swiftmailer/swiftmailer"), "symfony/mailer");
  assert.equal(index.get("doctrine/annotations"), true);
  assert.equal(index.get("monolog/monolog"), undefined);
  assert.equal(replacementKind("psr/http-factory", index), "package");
  assert.equal(replacementKind("https://example.com", index), "url");
  assert.equal(replacementKind("Symfony", index), "text");
  assert.equal(replacementKind("missing/package", index), "text");
});
