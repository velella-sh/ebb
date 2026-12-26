import assert from "node:assert/strict";
import { test } from "node:test";
import type { RegistryV2Rule } from "../../src/registry.js";
import type { Capture } from "../../tools/rule-checks/machine/claim.js";
// run.js loads the importers in the order their cycle with jvm.js needs.
import "../../tools/rule-checks/machine/run.js";
import { jvmClaim } from "../../tools/rule-checks/machine/jvm.js";

const url = `https://raw.githubusercontent.com/hibernate/hibernate.org/${"a".repeat(40)}/_data/projects/orm/releases/2.1/series.yml`;
const rule = {
  id: "java.framework.hibernate.hibernate.hibernate.2.1.support",
  purl: "pkg:maven/hibernate/hibernate",
  vers: "vers:maven/>=2.1-alpha|<2.2-alpha",
  event: "end-of-life",
  sources: [{ url, archiveUrl: url }],
} as unknown as RegistryV2Rule;
const captured = (body: string) => new Map<string, Capture>([[url, { url, body, sha256: "", at: "2026-12-26" }]]);

test("a Hibernate series supports a rule only when its file declares end-of-life", () => {
  assert.equal(jvmClaim(rule, captured("status: end-of-life\nlicense:\n"))?.date, false);
  assert.equal(jvmClaim(rule, captured("status: limited-support\n")), undefined);
  assert.equal(jvmClaim(rule, captured("displayed: false\n")), undefined);
  assert.equal(
    jvmClaim({ ...rule, vers: "vers:maven/>=2.1-alpha|<4.0-alpha" }, captured("status: end-of-life\n")),
    undefined,
  );
  assert.equal(jvmClaim({ ...rule, deadline: "2010-01-01" }, captured("status: end-of-life\n")), undefined);
});
