import assert from "node:assert/strict";
import { test } from "node:test";
import { rankActions } from "../../tools/coverage/actions-ranking.js";
import { actionClaim, actionSuccessor } from "../../tools/rule-checks/machine/actions.js";
import { RETIRED_RUNTIMES } from "../../tools/importers/github-actions.js";
import type { Capture } from "../../tools/rule-checks/machine/claim.js";
import type { RegistryV2Rule } from "../../src/registry.js";

const post = RETIRED_RUNTIMES["node16"]!.source.url;
const manifest = (tag: string) => `https://raw.githubusercontent.com/acme/act/${tag}/action.yml`;
const api = "https://api.github.com/repos/acme/act";
const captured = (entries: Record<string, string>) =>
  new Map<string, Capture>(
    Object.entries(entries).map(([url, body]) => [url, { url, body, sha256: "", at: "2026-12-26" }]),
  );
const rule = (event: string, vers: string, urls: string[], deadline?: string) =>
  ({
    ecosystem: "github-actions",
    purl: "pkg:github/acme/act",
    event,
    vers,
    deadline,
    sources: urls.map((url) => ({ url })),
  }) as unknown as RegistryV2Rule;

test("a runtime claim needs a manifest on each side of the range and a dated post", () => {
  const captures = captured({
    [post]: "<p>Node16 will reach end of life on November 12, 2024.</p>",
    [manifest("v2.0.0")]: "runs:\n  using: node16\n",
    [manifest("v3.0.0")]: "runs:\n  using: node24\n",
  });
  const urls = [post, manifest("v2.0.0"), manifest("v3.0.0")];
  const full = rule("end-of-support", "vers:semver/>=2.0.0|<3.0.0", urls, "2024-11-12");
  assert.equal(actionClaim(full, captures)?.date, true);
  const open = rule("end-of-support", "vers:semver/>=2.0.0|<3.0.0", urls.slice(0, 2), "2024-11-12");
  assert.equal(actionClaim(open, captures), undefined);
  const wrong = rule("end-of-support", "vers:semver/>=2.0.0|<4.0.0", urls, "2024-11-12");
  assert.equal(actionClaim(wrong, captures), undefined);
  assert.equal(actionSuccessor(full, "pkg:github/acme/act", "vers:semver/>=3.0.0", captures), true);
  assert.equal(actionSuccessor(full, "pkg:github/acme/act", "vers:semver/>=2.0.0", captures), false);
  const moving = rule(
    "end-of-support",
    "vers:semver/>=2.0.0|<3.0.0",
    [post, manifest("v2.0.0"), manifest("v3")],
    "2024-11-12",
  );
  const tags = new Map([...captures, ...captured({ [manifest("v3")]: "runs:\n  using: node24\n" })]);
  assert.equal(actionClaim(moving, tags), undefined);
});

test("an archive claim needs the owner's own archived flag", () => {
  const archived = rule("end-of-life", "vers:semver/*", [api]);
  const flag = (value: boolean, name = "acme/act") =>
    captured({ [api]: JSON.stringify({ full_name: name, archived: value }) });
  assert.equal(actionClaim(archived, flag(true))?.authoritative, true);
  assert.equal(actionClaim(archived, flag(false)), undefined);
  assert.equal(actionClaim(archived, flag(true, "other/act")), undefined);
});

test("actions are ranked by stars, covered and uncovered apart", () => {
  const report = rankActions(
    { measuredAt: "2026-12-26", stars: { "acme/act": 1, "acme/big": 9 } },
    [{ id: "github-actions.act", purl: "pkg:github/acme/act", confidence: "likely" }],
    () => ({ "claim-on-source": "none" }),
  );
  assert.deepEqual(
    report.uncovered.map(({ action }) => action),
    ["acme/big"],
  );
  assert.equal(report.covered[0]?.rules[0]?.confidence, "likely");
});
