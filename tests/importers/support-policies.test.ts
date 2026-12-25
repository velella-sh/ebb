import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { execute } from "../../tools/importers/run.js";
import { readRecording } from "../../tools/importers/recording.js";
import { policyRules, releasesUrl, rollingPolicies, supportPolicies } from "../../tools/importers/support-policies.js";
import { matchingClaimReferences, recordsClaim } from "../../tools/rule-checks/machine/claim.js";
import { vendorClaim } from "../../tools/rule-checks/machine/vendor.js";
import type { RegistryV2Rule } from "../../src/registry.js";

const replay = "tests/importers/recordings/support-policies.json";

async function recorded() {
  const recording = await readRecording(replay);
  return { recording, body: (url: string) => recording.responses.find((response) => response.url === url)!.body! };
}

test("a new release closes exactly the previous line", async () => {
  const { body } = await recorded();
  for (const policy of rollingPolicies) {
    const releases = JSON.parse(body(releasesUrl(policy)));
    const before = policyRules(policy, body(policy.source.url), JSON.stringify(releases), "2030-01-01");
    // Publish lines up to the first one this importer owns, then one successor at a time.
    const count = policy.shape.kind === "latest" ? policy.shape.count : 1;
    const version = (line: number) => (policy.level === "major" ? `${line}.0.0` : `0.${line}.0`);
    for (const line of Object.keys(releases.time)) {
      const number = Number(line.split(".")[policy.level === "major" ? 0 : 1]);
      if (number >= policy.first) delete releases.time[line];
    }
    for (let line = policy.first; line < policy.first + count; line++)
      releases.time[version(line)] = "2029-01-01T00:00:00Z";
    const open = policyRules(policy, body(policy.source.url), JSON.stringify(releases), "2030-01-01");
    releases.time[version(policy.first + count)] = "2029-06-01T00:00:00Z";
    const closed = policyRules(policy, body(policy.source.url), JSON.stringify(releases), "2030-01-01");
    assert.equal(open.length, 0, policy.product);
    assert.deepEqual(
      closed.map(({ id }) => id),
      [policy.id(policy.first)],
      policy.product,
    );
    assert.ok(before.length <= 1, policy.product);
  }
});

test("the recorded run replays through the claim gate", async () => {
  const { recording, body } = await recorded();
  const drafts = await execute(supportPolicies, { replay });
  assert.deepEqual(
    drafts.rules.map(({ id, deadline }) => [id, deadline]),
    // The ESLint page prints this end day for 9.x too.
    [["npm.package.eslint.9.support-policy", "2026-08-06"]],
  );
  const rule = drafts.rules[0] as RegistryV2Rule;
  const policy = rollingPolicies[0]!;
  const captures = new Map(
    [policy.source.url, releasesUrl(policy)].map((url) => [
      url,
      {
        url,
        body: body(url),
        sha256: createHash("sha256").update(body(url)).digest("hex"),
        at: recording.recordedAt,
      },
    ]),
  );
  assert.ok(recordsClaim(rule, releasesUrl(policy)));
  assert.deepEqual(matchingClaimReferences(rule, captures), []);
  assert.equal(vendorClaim(rule, {}, captures).date, true);
  assert.equal(vendorClaim({ ...rule, deadline: "2026-08-07" }, {}, captures).date, false);
});
