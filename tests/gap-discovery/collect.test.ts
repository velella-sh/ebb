import assert from "node:assert/strict";
import { test } from "node:test";
import { collect, samples } from "../../tools/gap-discovery/collect.js";
import { publicComponents, type ScanRow } from "../../tools/repo-scan/report.js";

test("only public pins contribute, merging versions by identity and retaining per-source counts", () => {
  const pin = { repository: "public/project", sha: "a" };
  const row = (repository: string, sha = "a") =>
    ({ pin: { repository, sha }, components: [{ purl: "pkg:npm/name@1" }, { purl: "pkg:npm/name@2" }] }) as ScanRow;
  const rows = [row(pin.repository), row(pin.repository, "b"), row("private/project"), row("unknown")];
  const components = publicComponents(
    rows,
    rows
      .slice(0, 1)
      .concat(rows.slice(2))
      .map((r) => r.pin),
    [
      { full_name: pin.repository, private: false },
      { full_name: "private/project", private: true },
    ],
  );
  assert.deepEqual(
    collect(
      [
        ...components,
        { purl: "pkg:npm/name", source: "coverage" },
        { purl: "pkg:npm/covered@4", source: "lock" },
        { purl: "bad", source: "lock" },
      ],
      new Set(["pkg:npm/covered"]),
    ),
    [{ purl: "pkg:npm/name", sources: { "public/project": 2, coverage: 1 } }],
  );
  assert.ok([...samples()].some((row) => row.purl.startsWith("pkg:npm/%40")));
});
