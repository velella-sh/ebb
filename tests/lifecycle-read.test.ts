import assert from "node:assert/strict";
import { test } from "node:test";
import { readCle } from "../src/cle/index.js";
import { LifecycleDocumentError } from "../src/lifecycle-docs.js";
import { exportCle } from "../src/export/cle.js";
import { readOpenEox } from "../src/openeox/index.js";
import { rule as base } from "./fixtures/lifecycle-rule.js";
import { exportOpenEoX } from "../tools/static-api/openeox.js";

const source = "https://example.test/doc.json";

test("readCle round-trips an exported document and matches like check()", () => {
  const [document] = exportCle([base]).documents;
  const read = readCle(JSON.stringify(document), { source, asOf: "2026-01-01" });
  assert.equal(read.rules.length, 1);
  assert.equal(read.rules[0]?.event, "end-of-life");
  assert.equal(read.rules[0]?.deadline, "2025-02-01");
  assert.equal(read.rules[0]?.vers, base.vers);
  assert.equal(read.check("pkg:npm/example", "1.5.0").status, "end-of-life");
  assert.equal(read.check("pkg:npm/example", "2.0.0").status, "ok");
  assert.deepEqual(readCle(document, { source, asOf: "2026-01-01" }).rules, read.rules);
});

test("readCle maps support programs and schedules future end of life", () => {
  const doc = {
    $schema: "https://tc54.org/schemas/cle/cle-1.0.0.schema.json",
    identifier: "pkg:npm/example",
    updatedAt: "2025-03-01T00:00:00Z",
    definitions: { support: [{ id: "ebb-active", description: "Active", url: "https://example.test/policy" }] },
    events: [
      {
        id: 3,
        type: "endOfLife",
        effective: "2030-01-01T00:00:00Z",
        published: "2025-03-01T00:00:00Z",
        versions: [{ range: "vers:npm/>=3.0.0|<4.0.0" }],
      },
      {
        id: 2,
        type: "endOfSupport",
        effective: "2025-01-01T00:00:00Z",
        published: "2025-01-01T00:00:00Z",
        supportId: "ebb-active",
        versions: [{ range: "vers:npm/>=3.0.0|<4.0.0" }],
      },
      {
        id: 1,
        type: "released",
        effective: "2024-01-01T00:00:00Z",
        published: "2024-01-01T00:00:00Z",
        version: "3.0.0",
      },
    ],
  };
  const read = readCle(doc, { source, asOf: "2026-01-01" });
  assert.deepEqual(read.rules.map((r) => r.event).sort(), ["end-of-active-support", "scheduled-end-of-life"]);
  assert.equal(read.rules.find((r) => r.event === "end-of-active-support")?.sources.length, 2);
  assert.equal(read.skipped.length, 1);
  assert.equal(read.check("pkg:npm/example", "3.1.0").status, "scheduled");
});

test("readCle reports every problem and produces no rules", () => {
  const bad = {
    $schema: "https://tc54.org/schemas/cle/cle-1.0.0.schema.json",
    identifier: "npm/example",
    updatedAt: "2025-03-01",
    events: [
      {
        id: 1,
        type: "endOfLife",
        effective: "2025-01-01T00:00:00Z",
        published: "2025-01-01T00:00:00Z",
        versions: [{ range: "nonsense" }],
        extra: 1,
      },
    ],
  };
  assert.throws(
    () => readCle(bad, { source }),
    (error: unknown) => {
      assert.ok(error instanceof LifecycleDocumentError);
      const pointers = error.issues.map((issue) => issue.pointer);
      assert.deepEqual(pointers, ["/updatedAt", "/identifier", "/events/0/extra"]);
      return true;
    },
  );
  const range = { ...bad, identifier: "pkg:npm/example", updatedAt: "2025-03-01T00:00:00Z" };
  delete (range.events[0] as Record<string, unknown>).extra;
  assert.throws(
    () => readCle(range, { source }),
    (e: unknown) => e instanceof LifecycleDocumentError && e.issues[0]?.pointer === "/events/0/versions/0/range",
  );
  assert.throws(() => readCle("{", { source }), LifecycleDocumentError);
  assert.throws(() => readCle({}, { source: "http://example.test" }), /HTTPS/);
});

test("readOpenEox round-trips an exported document and matches like check()", () => {
  const document = exportOpenEoX("pkg:npm/example", [base]);
  const read = readOpenEox(JSON.stringify(document), { source, asOf: "2026-01-01" });
  assert.equal(read.rules.length, 1);
  assert.equal(read.rules[0]?.event, "end-of-life");
  assert.equal(read.check("pkg:npm/example", "1.5.0").status, "end-of-life");
  assert.deepEqual(
    [read.check("pkg:npm/example", "0.9.0").status, read.check("pkg:npm/example", "0.9.0").reason],
    ["no-data", "before-oldest-line"],
  );
  assert.equal(read.skipped.length, 1);
});

test("readOpenEox rejects invalid documents with precise pointers", () => {
  const document = structuredClone(exportOpenEoX("pkg:npm/example", [base]))!;
  const core = document.records[0]!.core as Record<string, unknown>;
  core.end_of_life = "yesterday";
  core.bogus = 1;
  assert.throws(
    () => readOpenEox(document, { source }),
    (error: unknown) =>
      error instanceof LifecycleDocumentError &&
      error.issues.map((i) => i.pointer).join() === "/records/0/core/bogus,/records/0/core/end_of_life",
  );
});

test("CLE tracks withdrawals and distinguishes extended support from future custom policies", () => {
  const [doc] = exportCle([base]).documents;
  const date = "2025-01-01T00:00:00Z";
  const event = { effective: date, published: date, versions: [{ range: base.vers }] };
  const read = readCle(
    {
      ...doc,
      definitions: { support: ["custom", "ebb-extended"].map((id) => ({ id, description: id })) },
      events: [
        { id: 4, type: "withdrawn", eventId: 1, effective: date, published: date, references: [source] },
        { ...event, id: 3, type: "endOfSupport", supportId: "custom", effective: "2030-01-01T00:00:00Z" },
        { ...event, id: 2, type: "endOfSupport", supportId: "ebb-extended" },
        { ...event, id: 1, type: "endOfLife" },
      ],
    },
    { source, asOf: "2026-01-01" },
  );
  assert.deepEqual(
    read.rules.map((r) => r.event),
    ["end-of-extended-support"],
  );
  assert.deepEqual(
    read.skipped.map((s) => s.pointer),
    ["/events/0", "/events/1", "/events/3"],
  );
});

test("CLE diagnostics identify malformed references, rename targets and withdrawal IDs", () => {
  const [doc] = exportCle([base]).documents;
  const date = "2025-01-01T00:00:00Z";
  const event = { effective: date, published: date };
  const invalid = {
    ...doc,
    $schema: "unknown",
    identifier: [],
    definitions: { support: [{}] },
    events: [
      { ...event, id: 3, type: "componentRenamed", references: ["bad", "bad"], identifiers: [{}] },
      { ...event, id: 2, type: "withdrawn", eventId: 2, references: [] },
      { ...event, id: 1, type: "withdrawn", eventId: 0 },
    ],
  };
  assert.throws(
    () => readCle(invalid, { source }),
    (e: unknown) => {
      assert.ok(e instanceof LifecycleDocumentError);
      const pointers = e.issues.map((i) => i.pointer);
      for (const p of [
        "/$schema",
        "/identifier",
        "/definitions/support/0",
        "/events/0/references/0",
        "/events/0/references",
        "/events/0/identifiers",
        "/events/1/eventId",
        "/events/2/eventId",
      ])
        assert.ok(pointers.includes(p), p);
      return true;
    },
  );
  for (const input of [null, { ...doc, events: [] }])
    assert.throws(() => readCle(input, { source }), LifecycleDocumentError);
});
