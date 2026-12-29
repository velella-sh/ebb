import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";

import type { RegistryV2 } from "../../src/registry.js";
import { diffDrafts } from "../../tools/importers/diff.js";
import { ACTION_CANDIDATES } from "../../tools/importers/github-actions-candidates.js";
import {
  ACTION_NAME,
  githubActions,
  githubActionsRuntimeImporter,
  RETIRED_RUNTIMES,
} from "../../tools/importers/github-actions.js";
import { execute, runImporter } from "../../tools/importers/run.js";
import { withoutAccessDates } from "./evidence.js";
import { ImporterError } from "../../tools/importers/types.js";
import type { ImporterContext } from "../../tools/importers/types.js";

const recording = resolve("tests/importers/recordings/github-actions-runtime.json");

type Spec = string | { using?: string; file?: "action.yaml"; raw?: string } | Error;

/**
 * Serves `runs.using` per action and tag; anything not listed is a 404. A bare number is shorthand for the release
 * `vN.0.0` plus the moving tag `vN`. `file` picks action.yaml instead of action.yml.
 */
function actions(table: Record<string, Record<string, Spec>>, now = "2026-10-15"): ImporterContext {
  const tagsOf = (action: string) =>
    new Map(
      Object.entries(table[action] ?? {}).flatMap(([key, spec]) =>
        /^\d+$/.test(key) ? [[`v${key}.0.0`, spec] as const, [`v${key}`, spec] as const] : [[key, spec] as const],
      ),
    );
  return {
    now: new Date(`${now}T12:00:00Z`),
    async fetchText(url) {
      const refs = /^https:\/\/github\.com\/([^/]+\/[^/]+)\.git\/info\/refs\?service=git-upload-pack$/.exec(url);
      if (refs) return [...tagsOf(refs[1]!).keys()].map((tag) => `003f${"a".repeat(40)} refs/tags/${tag}\n`).join("");
      const match = /^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/(v[\d.]+)\/(action\.ya?ml)$/.exec(url);
      assert.ok(match, `unexpected URL ${url}`);
      const entry = tagsOf(match[1]!).get(match[2]!);
      if (entry instanceof Error) throw entry;
      const spec = typeof entry === "string" ? { using: entry } : entry;
      if (!spec || (spec.file ?? "action.yml") !== match[3]) throw new ImporterError(`GET ${url} failed: HTTP 404`);
      return spec.raw ?? `name: x\nruns:\n  using: ${spec.using}\n  main: dist/index.js\n`;
    },
  };
}

test("drafts a rule for every candidate that still has releases on a retired runtime, from the recording", async () => {
  const drafts = await execute(githubActionsRuntimeImporter, { replay: recording });
  const existing = JSON.parse(await readFile(resolve("registry/github-actions.json"), "utf8")) as RegistryV2;
  for (const draft of drafts.rules) {
    const current = existing.rules.find((rule) => rule.id === draft.id);
    // The registry leaves v1 and v2 of cache and the artifact actions to their service rules.
    if (current) assert.equal(draft.vers, current.vers, draft.id);
  }
  const checkout = drafts.rules.find((rule) => rule.id === "github-actions.checkout.node20")!;
  assert.equal(checkout.purl, "pkg:github/actions/checkout");
  assert.equal(checkout.event, "end-of-support");
  assert.equal(checkout.title, "Unsupported actions/checkout Node.js 20 runtime");
  assert.equal(
    checkout.summary,
    "Releases 4.0.0 to 4.4.0 of actions/checkout run on Node.js 20. GitHub removed Node.js 20 from Actions runners on 2026-09-23.",
  );
  assert.equal(checkout.replacement, "actions/checkout@v5 or later");
  assert.equal(checkout.deadline, "2026-09-23");
  assert.deepEqual(checkout["x-github-actions"], { supportedFromMajor: 5, majorTags: [4] });
  assert.deepEqual(
    withoutAccessDates(checkout.sources)
      .slice(1)
      .map((source) => source.url.replace("https://raw.githubusercontent.com/actions/checkout/", "")),
    ["v4.0.0/action.yml", "v5.0.0/action.yml", "v4/action.yml"],
  );
  assert.equal(checkout.migration, undefined, "action-specific guidance is written by a person");
  assert.deepEqual(drafts.notes, []);
});

test("reproduces the registry's ranges for checkout, setup-node, and cache", async () => {
  const existing = JSON.parse(await readFile(resolve("registry/github-actions.json"), "utf8")) as RegistryV2;
  const diff = diffDrafts(await execute(githubActionsRuntimeImporter, { replay: recording }), existing);
  // cache's Node.js 12 band is the range the registry records as the v1–v2 cache service.
  assert.deepEqual(diff.duplicates, [
    { draft: "github-actions.cache.node12", existing: "github-actions.cache.service-v1-v2" },
  ]);
  for (const id of ["checkout.node20", "setup-node.node20", "cache.node20"].map((name) => `github-actions.${name}`)) {
    const change = diff.changed.find((entry) => entry.id === id);
    assert.deepEqual([change?.dates ?? [], change?.fields.filter((field) => field.field === "vers") ?? []], [[], []]);
  }
});

test("a runtime counts as retired on the day GitHub removed it, and the rule follows the calendar", async () => {
  const cycle = { "actions/checkout": { 2: "node12", 3: "node16", 4: "node20", 5: "node24" } };
  const only = (now: string) =>
    runImporter(
      githubActionsRuntimeImporter,
      actions(Object.fromEntries(ACTION_CANDIDATES.map((name) => [name, cycle["actions/checkout"]])), now),
    );

  const before = await only("2026-09-22");
  const checkoutBefore = before.rules.find((rule) => rule.id === "github-actions.checkout.node16")!;
  assert.equal(
    checkoutBefore.vers,
    "vers:semver/>=3.0.0|<4.0.0",
    "Node 20 still works the day before, so v4 is supported",
  );
  assert.equal(checkoutBefore.deadline, "2024-11-12");
  assert.equal(
    checkoutBefore.summary,
    "Release 3.0.0 of actions/checkout runs on Node.js 16. GitHub removed Node.js 16 from Actions runners on 2024-11-12.",
  );
  assert.equal(checkoutBefore["x-github-actions"]!.supportedFromMajor, 4);

  const onTheDay = await only("2026-09-23");
  assert.equal(
    onTheDay.rules.find((rule) => rule.id === "github-actions.checkout.node20")!.vers,
    "vers:semver/>=4.0.0|<5.0.0",
  );

  const early = await only("2023-08-13");
  assert.deepEqual(
    early.rules.map((rule) => rule.id).filter((id) => id.startsWith("github-actions.checkout")),
    [],
    "nothing was retired yet",
  );
  const afterNode12 = await only("2023-08-14");
  assert.equal(
    afterNode12.rules.find((rule) => rule.id === "github-actions.checkout.node12")!.vers,
    "vers:semver/<3.0.0",
  );
});

test("keeps the retired runtimes table to confirmed, dated, sourced facts", () => {
  assert.deepEqual(Object.keys(RETIRED_RUNTIMES), ["node12", "node16", "node20"]);
  for (const [runtime, entry] of Object.entries(RETIRED_RUNTIMES)) {
    assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/, runtime);
    assert.match(entry.source.url, /^https:\/\/github\.blog\/changelog\//, runtime);
    assert.ok(entry.source.title.length > 5);
  }
  assert.ok(
    RETIRED_RUNTIMES.node12!.date < RETIRED_RUNTIMES.node16!.date &&
      RETIRED_RUNTIMES.node16!.date < RETIRED_RUNTIMES.node20!.date,
  );
});

test("handles actions that are not plain JavaScript actions or have nothing to report", async () => {
  const names = ACTION_CANDIDATES;
  const table: Record<string, Record<string, string>> = {};
  table[names[0]!] = { 1: "composite", 2: "composite" };
  table[names[1]!] = { 1: "node20", 2: "node24", 3: "node24" }; // an old major on a retired runtime: gets a rule
  table[names[2]!] = { 1: "node24", 2: "node24" }; // nothing retired
  table[names[3]!] = { 1: "node20", 2: "node20" }; // nothing supported yet
  const result = await runImporter(githubActionsRuntimeImporter, actions(table));
  assert.ok(result.notes.includes(`Skipped ${names[0]}: not a JavaScript action (runs.using is composite).`));
  assert.ok(
    result.notes.includes(
      `Skipped ${names[3]}: no release runs on a supported runtime yet (the latest, 2.0.0, uses node20).`,
    ),
  );
  assert.ok(
    result.notes.some(
      (note) => note.startsWith("No release uses a retired runtime, so no rule") && note.includes(names[2]!),
    ),
  );
  assert.ok(result.rules.some((rule) => rule.id.endsWith(".node20") && rule.purl === `pkg:github/${names[1]}`));
  assert.ok(
    names
      .slice(4)
      .every((name) => result.notes.includes(`Skipped ${name}: no action.yml was found at any release tag.`)),
  );
});

test("leaves Docker and composite releases out of every Node.js range", async () => {
  const table = Object.fromEntries(
    ACTION_CANDIDATES.map((name) => [name, { 2: "docker", 3: "composite", 4: "node16", 5: "node20", 6: "node24" }]),
  );
  const result = await runImporter(githubActionsRuntimeImporter, actions(table));
  const vers = (id: string) => result.rules.find((rule) => rule.id === `github-actions.checkout.${id}`)!.vers;
  assert.equal(vers("node16"), "vers:semver/>=4.0.0|<5.0.0");
  assert.equal(vers("node20"), "vers:semver/>=5.0.0|<6.0.0");
});

test("splits runtimes that change inside a major, and records what each moving major tag runs", async () => {
  const table = Object.fromEntries(
    ACTION_CANDIDATES.map((name) => [
      name,
      {
        "v1.13.0": "node12",
        "v1.14.0": "node16",
        "v1.14.1": "node12",
        "v2.11.1": "node16",
        "v2.12.0": "node20",
        "v3.0.0": "node24",
        v1: "node12",
        v2: "node16",
        v3: "node24",
      },
    ]),
  );
  const result = await runImporter(githubActionsRuntimeImporter, actions(table));
  const rules = result.rules.filter((rule) => rule.purl === "pkg:github/actions/checkout");
  assert.deepEqual(
    rules.map((rule) => [rule.id.split(".").at(-1), rule.vers, rule["x-github-actions"]]),
    [
      ["node12", "vers:semver/<1.14.0|>=1.14.1|<2.11.1", { majorTags: [1] }],
      ["node16", "vers:semver/>=1.14.0|<1.14.1|>=2.11.1|<2.12.0", { majorTags: [2] }],
      ["node20", "vers:semver/>=2.12.0|<3.0.0", { supportedFromMajor: 3, majorTags: [] }],
    ],
  );
  assert.match(rules[0]!.summary, /^Releases 1\.13\.0 and 1\.14\.1 of actions\/checkout run on Node\.js 12\./);
});

test("reads action.yaml when an action has no action.yml, and tolerates a missing first major", async () => {
  const table = Object.fromEntries(
    ACTION_CANDIDATES.map((name) => [
      name,
      { 2: { using: "node20", file: "action.yaml" as const }, 3: { using: "node24", file: "action.yaml" as const } },
    ]),
  );
  const result = await runImporter(githubActionsRuntimeImporter, actions(table));
  const rule = result.rules.find((candidate) => candidate.id === "github-actions.checkout.node20")!;
  assert.equal(rule.vers, "vers:semver/<3.0.0");
  assert.equal(rule.sources[1]!.url, "https://raw.githubusercontent.com/actions/checkout/v2.0.0/action.yaml");
});

test("an action's metadata that cannot be read does not decide anything", async () => {
  const table = Object.fromEntries(
    ACTION_CANDIDATES.map((name) => [
      name,
      {
        1: { raw: ": : not yaml : [" },
        2: { raw: "name: no runs section\n" },
        3: "node20",
        4: "node24",
      },
    ]),
  );
  const result = await runImporter(githubActionsRuntimeImporter, actions(table));
  assert.equal(
    result.rules.find((rule) => rule.id === "github-actions.checkout.node20")!.vers,
    "vers:semver/>=3.0.0|<4.0.0",
  );
});

test("any failure other than a missing file stops the run", async () => {
  const table = Object.fromEntries(ACTION_CANDIDATES.map((name) => [name, { 1: "node20", 2: "node24" }]));
  table["actions/checkout"] = { 1: new ImporterError("GET x failed: HTTP 503") } as never;
  await assert.rejects(runImporter(githubActionsRuntimeImporter, actions(table)), /HTTP 503/);
});

test("the candidate list holds valid, sorted, distinct owner/repo names", () => {
  assert.deepEqual([...ACTION_CANDIDATES], [...ACTION_CANDIDATES].sort());
  assert.equal(new Set(ACTION_CANDIDATES.map((name) => name.toLowerCase())).size, ACTION_CANDIDATES.length);
  for (const name of ACTION_CANDIDATES) assert.match(name, ACTION_NAME, name);
  for (const name of ["", "actions", "actions/", "/checkout", "github/codeql-action/init", "a b/c"])
    assert.doesNotMatch(name, ACTION_NAME, name);
});

test("actions that share a repository name get distinct rule ids", async () => {
  const table = Object.fromEntries(
    ["a-owner/action", "b-owner/action", "actions/labeler", "c-owner/labeler"].map((name) => [
      name,
      { "1": "node20", "2": "node24" },
    ]),
  );
  const drafts = await githubActions(Object.keys(table)).import(actions({ ...table }));
  assert.deepEqual(
    drafts.rules.map((rule) => rule.id).filter((id) => /action\.|labeler/.test(id)),
    [
      "github-actions.a-owner.action.node20",
      "github-actions.labeler.node20",
      "github-actions.b-owner.action.node20",
      "github-actions.c-owner.labeler.node20",
    ],
  );
});
