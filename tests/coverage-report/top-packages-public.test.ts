import assert from "node:assert/strict";
import { test } from "node:test";
import {
  newestTopPackages,
  percentLabel,
  registryLabel,
  TOP_PACKAGES_DIRECTORY,
} from "../../tools/coverage/top-packages.js";

test("the public coverage report and gaps list match the newest monthly metrics", {
  skip: process.env.EBB_TEST_TOP_PACKAGES_PUBLIC !== "1",
}, async () => {
  const metrics = await newestTopPackages(TOP_PACKAGES_DIRECTORY, new Date().toISOString().slice(0, 10));
  assert.ok(metrics, "Expected committed top-package metrics");
  const pages = ["https://velella.sh/ebb/coverage-report/", "https://velella.sh/ebb/gaps/"];
  await Promise.all(
    pages.map(async (url) => {
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      assert.ok(response.ok, `${response.status} for ${url}`);
      const html = await response.text();
      for (const row of metrics.registries) {
        const expected = `${registryLabel(row.registry)}: ${row.covered} of ${row.flagged} flagged packages covered (${percentLabel(row.percentage)})`;
        const line = html.split("</li>").find((item) => item.includes(expected));
        assert.ok(line, `Missing "${expected}" on ${url}`);
        assert.ok(line.includes(row.snapshot.sha256), `Wrong ${row.registry} snapshot hash on ${url}`);
        assert.ok(line.includes(row.snapshot.sourceDate), `Wrong ${row.registry} snapshot date on ${url}`);
      }
    }),
  );
});
