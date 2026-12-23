import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectModel, verifyModels } from "../../tools/precision/verify-models.js";
import type { RegistryV2Rule } from "../../src/registry.js";

function rule(purl: string, event: string, deadline?: string, successors: string[] = [], extra: object = {}) {
  return {
    purl: "pkg:generic/" + purl,
    vers: "vers:lexicographic/" + purl.split("/").at(-1),
    event,
    ...(deadline && { deadline }),
    replacements: successors.map((name) => ({ purl: "pkg:generic/x/" + name })),
    sources: [{ url: "https://example.org" }],
    provenance: { reviewedAt: "2026-06-01" },
    ...extra,
  } as unknown as RegistryV2Rule;
}

test("OpenAI: the latest notice wins and the section sets the event", () => {
  const head =
    "| Shutdown date | Affected model | Recommended replacement | Notice date |\n| --- | --- | --- | --- |\n";
  const body =
    "## Upcoming deprecations\n" +
    head +
    "| **Jan 6, 2027** | `tts-1` | `new` (`reasoning.mode: pro`) | Oct 1, 2026 |\n" +
    "## Past deprecations\n" +
    head +
    "| **Mar 26, 2026** | `old` | `next` | Sep 26, 2025 |\n" +
    "| **Jun 13, 2024** Earliest estimate | `old` | `first` | Jun 13, 2023 |\n" +
    "| **Oct 28, 2024** | New fine-tuning training on `tts-1` | `other` | Aug 29, 2024 |\n";
  const check = (r: RegistryV2Rule) => inspectModel(r, "models-openai-api", body);
  const tts = rule("openai-api/tts-1", "scheduled-end-of-life", "2027-01-06", ["new"]);
  assert.equal(check(tts), "agree");
  assert.equal(check({ ...tts, deadline: "2027-01-07" }), "disagree");
  assert.equal(check({ ...tts, event: "end-of-life" }), "disagree");
  assert.equal(check({ ...tts, replacements: [] }), "disagree");
  assert.equal(check(rule("openai-api/old", "end-of-life", "2026-03-26", ["next"])), "agree");
  assert.equal(check(rule("openai-api/old", "end-of-life", "2024-06-13", ["first"])), "disagree");
  assert.equal(check(rule("openai-api/absent", "end-of-life", "2026-03-26")), "unverified");
});

test("Anthropic: history rows, undated aliases and models missing from the status table", () => {
  const body =
    "| claude-b | Deprecated | June 9, 2026 | To be announced |\n" +
    "\n### 2024-09-04: old models\n" +
    "| Retirement date | Deprecated model | Recommended replacement |\n" +
    "| November 6, 2024 | `claude-a-1` | `claude-c` or `claude-d` |\n" +
    "This retirement includes `claude-a`, the same model's ID without a date.\n";
  const check = (r: RegistryV2Rule) => inspectModel(r, "models-anthropic-api", body);
  const alias = rule("anthropic-api/claude-a", "end-of-life", "2024-11-06", ["claude-c", "claude-d"]);
  assert.equal(check(alias), "agree");
  assert.equal(check({ ...alias, replacements: alias.replacements!.slice(1) }), "disagree");
  assert.equal(check(rule("anthropic-api/claude-b", "deprecated")), "agree");
  assert.equal(check(rule("anthropic-api/claude-b", "deprecated", "2026-06-09")), "disagree");
});

test("Gemini: estimates, a replacement of None and a routing date", () => {
  const row = (model: string, date: string, next: string) => `<tr><td>\`${model}\`<td>${date}<td>${next}`;
  const body =
    "earliest\npossible <table><tr><th>Model<th>Shutdown date<th>Recommended replacement" +
    row("soon", "January 30, 2027", "`next`") +
    row("gone", "December 15, 2025", "None (see [`other`](/docs/(x)))") +
    row("moved", "December 1, 2025", "`next` (the endpoint routes requests)") +
    "</table>";
  const check = (r: RegistryV2Rule) => inspectModel(r, "models-gemini-api", body);
  const soon = rule("gemini-api/soon", "scheduled-end-of-life", "2027-01-30", ["next"], { estimated: true });
  assert.equal(check(soon), "agree");
  assert.equal(check({ ...soon, estimated: false }), "disagree");
  assert.equal(check(rule("gemini-api/gone", "end-of-life", "2025-12-15")), "agree");
  assert.equal(check(rule("gemini-api/gone", "end-of-life", "2025-12-15", ["other"])), "disagree");
  assert.equal(check(rule("gemini-api/moved", "deprecated", undefined, ["next"])), "unverified");
});

test("Bedrock: the date belongs to the Region, and the archive only fills gaps", async () => {
  const body =
    "\n- **Anthropic**\n  - **Model ID:** a.m-v1:0 (bedrock-runtime), a.m (bedrock-mantle)\n" +
    "  - **Regions:** us-east-1 / **Legacy date:** May 1, 2026 / **EOL date:** November 13, 2026\n" +
    "  - **Regions:** ca-central-1 / **Legacy date:** May 1, 2026 / **EOL date:** November 27, 2026\n" +
    "**Models that have reached EOL**\n\n- **Meta**\n  - **Model ID:** meta.x\n" +
    "  - **Regions:** us-east-1\n  - **EOL date:** July 7, 2026\n";
  const check = (r: RegistryV2Rule) => inspectModel(r, "models-aws-bedrock", body);
  assert.equal(check(rule("aws-bedrock/ca-central-1/a.m", "scheduled-end-of-life", "2026-11-27")), "agree");
  assert.equal(check(rule("aws-bedrock/us-east-1/a.m-v1:0", "scheduled-end-of-life", "2026-11-27")), "disagree");
  assert.equal(check(rule("aws-bedrock/eu-west-1/a.m", "scheduled-end-of-life", "2026-11-13")), "unverified");
  const gone = rule("aws-bedrock/us-east-1/meta.x", "end-of-life", "2026-07-07", [], {
    provenance: { importer: "models-aws-bedrock" },
    sources: [{ url: "https://example.org", archiveUrl: "https://example.org/copy" }],
  });
  const read = async (url: string) => (url.endsWith("/copy") ? body : "nothing listed");
  assert.equal(await verifyModels(gone, read), "agree");
  assert.equal(await verifyModels(rule("aws-bedrock/us-east-1/meta.x", "end-of-life"), read), undefined);
});
