import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { producerIssues } from "../../src/conformance/producer.js";
import { locate } from "../../src/validate/discover.js";
import { jsonSource } from "../../src/validate/locations.js";

test("document validation reuses producer checks and identifies structural and semantic fields", async () => {
  const content = await readFile("registry/npm.json", "utf8");
  const document = JSON.parse(content);
  assert.deepEqual(await producerIssues(document, "2026-12-02"), []);
  const first = document.rules[0];
  const structural = structuredClone(document);
  delete structural.rules[0].title;
  const structuralIssues = await producerIssues(structural, "2026-12-02");
  assert.ok(structuralIssues.some(({ id, pointer }) => id === "ELF-RULE-01" && pointer === "/rules/0/title"));
  first.sources[0].accessedAt = "2026-02-29";
  const source = jsonSource("registry.json", JSON.stringify(document, null, 2));
  const located = (await producerIssues(source.input, "2026-12-02")).map((issue) => locate(source, issue));
  const issue = located.find(
    ({ id, pointer }) => id === "ELF-EVIDENCE-01" && pointer === "/rules/0/sources/0/accessedAt",
  );
  assert.ok(issue);
  assert.match(JSON.stringify(document, null, 2).split("\n")[issue.line - 1]!, /"accessedAt": "2026-02-29"/u);
});
