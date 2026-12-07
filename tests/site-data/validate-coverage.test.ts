import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { compileSiteDataSchema, validateSiteDataDir } from "../../tools/site-data/validate.js";

async function workspace(files: Record<string, unknown>, schema: unknown = {}) {
  const root = await mkdtemp(join(tmpdir(), "ebb-site-validate-"));
  const schemaPath = join(root, "schema.json");
  await writeFile(schemaPath, JSON.stringify(schema));
  const data = join(root, "data");
  await mkdir(data);
  for (const [name, value] of Object.entries(files)) {
    await mkdir(join(data, name.split("/").slice(0, -1).join("/")), { recursive: true });
    await writeFile(join(data, name), typeof value === "string" ? value : JSON.stringify(value));
  }
  return { root, data, schemaPath };
}

const component = { recordType: "component", id: "c1", slug: "node", title: "Node", summary: "Runtime" };
const rule = { recordType: "rule", id: "r1", slug: "node-eol", title: "Node EOL", summary: "Ends" };
const line = { recordType: "release-line", id: "l1", slug: "node-22", title: "Node 22", summary: "LTS" };

test("compileSiteDataSchema compiles the repository schema by default", async () => {
  const validate = await compileSiteDataSchema();
  assert.equal(typeof validate, "function");
});

test("validateSiteDataDir accepts consistent collections, folders and cross references", async () => {
  const { root, data, schemaPath } = await workspace({
    "components.json": { records: [component] },
    "rules.json": { records: [rule] },
    "lines.json": { records: [line] },
    "components/node.json": { ...component, links: { rules: ["node-eol"], lines: ["node-22"] } },
    "rules/node-eol.json": { ...rule, links: { component: "node", replacementComponent: "node" } },
    "lines/node-22.json": { ...line, links: { component: "node", rule: "node-eol" } },
    "components/readme.txt": "ignored",
    "rules/readme.txt": "ignored",
    "lines/readme.txt": "ignored",
    "ecosystems.json": { ecosystems: [{ recordIds: ["c1"] }, {}] },
    "upcoming.json": { months: [{ events: [{ ruleId: "r1", componentId: "c1" }] }, {}] },
    "releases.json": { releases: [{ added: ["r1"], changed: ["r1"], removed: ["r1"] }, {}] },
    "redirects.json": {},
    "index.json": {},
  });
  try {
    const result = await validateSiteDataDir(data, { schemaPath });
    assert.deepEqual(result, { valid: true, checkedFiles: 11 });
    assert.deepEqual(await validateSiteDataDir(join(data, "missing"), { schemaPath }), {
      valid: true,
      checkedFiles: 0,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("validateSiteDataDir reports schema, text and reference problems", async () => {
  const long = "x".repeat(71);
  const { root, data, schemaPath } = await workspace(
    {
      "components.json": { records: [{ ...component, title: long, summary: "*bold* and <b>html</b>" }] },
      "rules.json": { records: [{ ...rule, title: "<i>x</i>", summary: "y".repeat(161) }] },
      "components/node.json": {
        ...component,
        title: "Has `code`",
        links: { rules: ["ghost"], lines: ["ghost"] },
      },
      "rules/node-eol.json": { ...rule, links: { component: "ghost", replacementComponent: "ghost" } },
      "lines/node-22.json": { ...line, links: { component: "ghost", rule: "ghost" } },
      "ecosystems.json": { ecosystems: [{ recordIds: ["nope"] }] },
      "upcoming.json": { months: [{ events: [{ ruleId: "nope", componentId: "nope" }] }] },
      "releases.json": { releases: [{ added: ["nope"] }] },
    },
    { type: "object", required: ["id", "recordType"] },
  );
  try {
    await assert.rejects(validateSiteDataDir(data, { schemaPath }), (error: Error) => {
      assert.match(error.message, /Site data validation failed with \d+ error/);
      assert.match(error.message, /failed schema validation/);
      assert.match(error.message, /title exceeds 70 characters/);
      assert.match(error.message, /summary contains HTML/);
      assert.match(error.message, /summary contains Markdown/);
      return true;
    });
    // The message lists only the first 20 problems, so check the remaining kinds with smaller inputs.
  } finally {
    await rm(root, { recursive: true, force: true });
  }

  const second = await workspace(
    {
      "components/node.json": {
        ...component,
        title: "Has `code`",
        links: { rules: ["ghost"], lines: ["ghost"] },
      },
      "rules/node-eol.json": {
        ...rule,
        title: "<i>x</i>",
        summary: "y".repeat(161),
        links: { component: "ghost", replacementComponent: "ghost" },
      },
      "lines/node-22.json": { ...line, links: { component: "ghost", rule: "ghost" } },
      "ecosystems.json": { ecosystems: [{ recordIds: ["nope"] }] },
      "upcoming.json": { months: [{ events: [{ ruleId: "nope", componentId: "nope" }] }] },
      "releases.json": { releases: [{ added: ["nope"] }] },
    },
    { type: "object", required: ["nothing-here"] },
  );
  try {
    await assert.rejects(validateSiteDataDir(second.data, { schemaPath: second.schemaPath }), (error: Error) => {
      for (const pattern of [
        /components\/node\.json failed schema/,
        /rules\/node-eol\.json failed schema/,
        /lines\/node-22\.json failed schema/,
        /ecosystems\.json failed schema/,
        /title contains Markdown characters/,
        /title contains HTML/,
        /summary exceeds 160/,
      ]) {
        assert.match(error.message, pattern);
      }
      return true;
    });
  } finally {
    await rm(second.root, { recursive: true, force: true });
  }

  const third = await workspace({
    "components/node.json": { ...component, links: { rules: ["ghost"], lines: ["ghost"] } },
    "rules/node-eol.json": { ...rule, links: { component: "ghost", replacementComponent: "ghost" } },
    "lines/node-22.json": { ...line, links: { component: "ghost", rule: "ghost" } },
    "ecosystems.json": { ecosystems: [{ recordIds: ["nope"] }] },
    "upcoming.json": { months: [{ events: [{ ruleId: "nope", componentId: "nope" }] }] },
    "releases.json": { releases: [{ added: ["nope"] }] },
  });
  try {
    await assert.rejects(validateSiteDataDir(third.data, { schemaPath: third.schemaPath }), (error: Error) => {
      for (const pattern of [
        /linked rule slug "ghost"/,
        /linked line slug "ghost"/,
        /linked component slug "ghost"/,
        /linked replacementComponent slug "ghost"/,
        /ecosystems\.json references non-existent component id "nope"/,
        /upcoming\.json references non-existent rule id "nope"/,
        /releases\.json references non-existent rule id "nope"/,
      ]) {
        assert.match(error.message, pattern);
      }
      return true;
    });
  } finally {
    await rm(third.root, { recursive: true, force: true });
  }
});
