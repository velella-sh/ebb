import assert from "node:assert/strict";
import { test } from "node:test";
import { checkProducer } from "../../src/conformance/producer.js";
import { CLE_SCHEMA } from "../../src/export/cle.js";
import { readCleFeed, type CleFeed } from "../../tools/importers/cle-parse.js";
import { cleImporter } from "../../tools/importers/cle.js";
import { execute } from "../../tools/importers/run.js";

test("real Apache CLE recording produces upstream, channel-scoped drafts accepted by the producer", async () => {
  const { ecosystem, rules, observedAt, notes } = await execute(cleImporter, {
    replay: "tests/fixtures/cle/apache-maven.recording.json",
  });
  assert.ok(rules.length > 50);
  assert.ok(rules.every((rule) => rule.provenance.method === "upstream"));
  assert.ok(rules.every((rule) => rule.event === "removed" && rule.purl === "pkg:software-id/apache.org/maven"));
  assert.ok(
    rules.every((rule) => rule.summary.includes("primary ASF download servers") && rule.summary.includes("Archived")),
  );
  assert.ok(rules.every((rule) => rule.sources[0]?.url === "https://release-catalog.apache.org/maven/cle.json"));
  assert.ok(notes.some((note) => note.includes("withdrawn by the publisher")));
  assert.deepEqual(await checkProducer({ schemaVersion: "ebb.registry.v2", ecosystem, rules }, observedAt), []);
});

test("CLE pages apply later withdrawals and note invalid ranges", async () => {
  const feed: CleFeed = {
    owner: "Example",
    url: "https://example.test/first",
    purl: "pkg:npm/example",
    announcement: "https://example.test/",
    terms: "https://example.test/terms",
  };
  const end = { effective: "2025-01-01T10:00:00Z", published: "2024-01-01T00:00:00Z" };
  const basic = { $schema: CLE_SCHEMA, identifier: feed.purl, updatedAt: end.published };
  const pages = new Map([
    [
      feed.url,
      {
        ...basic,
        events: [{ id: 1, type: "endOfLife", versions: [{ range: "vers:npm/1.0.0" }], ...end }],
        next: "https://example.test/next",
      },
    ],
    [
      "https://example.test/next",
      {
        ...basic,
        events: [
          { id: 4, type: "withdrawn", eventId: 1, ...end },
          { id: 3, type: "endOfLife", versions: [{ range: "vers:npm/invalid version" }], ...end },
          { id: 2, type: "endOfLife", versions: [{ range: "vers:npm/2.0.0" }], ...end },
        ],
      },
    ],
  ]);
  const context = {
    now: new Date("2026-01-01"),
    async fetchText(url: string) {
      return JSON.stringify(pages.get(url));
    },
  };
  const result = await readCleFeed(feed, "npm", context);
  assert.deepEqual(
    result.rules.map(({ vers }) => vers),
    ["vers:npm/2.0.0"],
  );
  assert.equal(result.rules[0]?.sources[0]?.url, "https://example.test/next");
  assert.equal(result.rules[0]?.sources[0]?.pointer, "/events/2/effective");
  assert.ok(result.notes.some((note) => note.includes("invalid version")));
  assert.ok(result.notes.some((note) => note.includes("Event 1: withdrawn")));
  pages.set(feed.url, { ...pages.get(feed.url)!, next: "https://elsewhere.test/next" });
  await assert.rejects(readCleFeed(feed, "npm", context), /stay on the feed's HTTPS origin/);
});
