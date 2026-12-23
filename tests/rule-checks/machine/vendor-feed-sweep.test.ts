import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { validateRegistryV2 } from "../../../src/registry.js";
import { readGateEvidence } from "../../../tools/rule-checks/machine/recording.js";
import { vendorDistroSuccessor, vendorFeedClaim, vendorFeeds } from "../../../tools/rule-checks/machine/vendor-feed.js";

// jvm.js cannot be the first module of its import cycle, so it loads after vendor-feed.js.
const { jvmClaim, jvmSuccessor } = await import("../../../tools/rule-checks/machine/jvm.js");

test("recorded vendor evidence never proves a claim whose range was changed", async () => {
  const captures = new Map((await readGateEvidence(".")).captures.map((capture) => [capture.url, capture]));
  let proven = 0;
  for (const file of await readdir("registry")) {
    if (!file.endsWith(".json")) continue;
    const text = await readFile(`registry/${file}`, "utf8");
    if (!text.includes('"ebb.registry.v2"')) continue;
    for (const rule of validateRegistryV2(text).rules) {
      const importer = rule.provenance.importer ?? "";
      vendorDistroSuccessor(rule, "*", "2026-12-20", captures);
      jvmSuccessor(rule, "pkg:generic/oracle-jdk", undefined, captures, "2026-12-20");
      if (jvmClaim(rule, captures))
        assert.equal(jvmClaim({ ...rule, vers: "vers:intdot/>=999999" }, captures), undefined, rule.id);
      if (!vendorFeeds.has(importer) && importer !== "dev-tools") continue;
      if (!vendorFeedClaim(rule, captures)) continue;
      proven++;
      assert.equal(vendorFeedClaim({ ...rule, vers: "vers:intdot/>=999999" }, captures), undefined, rule.id);
    }
  }
  assert.ok(proven > 0);
});
