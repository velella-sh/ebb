import assert from "node:assert/strict";
import { test } from "node:test";
import { registrationUrl } from "../../tools/importers/nuget-deprecation.js";
import {
  readRegistration,
  reconcileNugetSnapshots,
  snapshotNugetRegistration,
} from "../../tools/importers/nuget-version-history.js";
import type { ImporterContext } from "../../tools/importers/types.js";

const context = (entries: object[]): ImporterContext => ({
  now: new Date("2026-12-20T00:00:00Z"),
  async fetchText() {
    return JSON.stringify({
      items: [{ "@id": `${registrationUrl("Demo")}#page`, items: entries.map((catalogEntry) => ({ catalogEntry })) }],
    });
  },
});
const old = { version: "1.0.0", deprecation: { reasons: ["Legacy"], message: "old" } };

test("registration snapshots separate added, changed and withdrawn versions", async () => {
  const before = await snapshotNugetRegistration(
    context([old, { version: "2.0.0" }, { version: "3.0.0", deprecation: { reasons: ["Other"] } }]),
    "Demo",
  );
  const after = await snapshotNugetRegistration(
    context([{ version: "1.0.0" }, { version: "2.0.0", listed: false }, { version: "4.0.0" }]),
    "Demo",
  );
  const revision = reconcileNugetSnapshots(before, after);
  assert.deepEqual(revision.added, ["pkg:nuget/demo@4.0.0.0"]);
  assert.deepEqual(revision.withdrawn, ["pkg:nuget/demo@1.0.0.0", "pkg:nuget/demo@3.0.0.0"]);
  assert.deepEqual(
    revision.changed.map(({ version }) => version),
    ["2.0.0"],
  );
  assert.deepEqual(reconcileNugetSnapshots(before, before).unchanged.length, 3);
  const partial = reconcileNugetSnapshots(before, { ...after, complete: false });
  assert.equal(partial.preserved, true);
  assert.deepEqual(partial.withdrawn, []);
});

test("a missing registration is incomplete, and broken pages are errors", async () => {
  const failing = (message: string): ImporterContext => ({
    now: new Date(),
    async fetchText() {
      throw new Error(message);
    },
  });
  assert.equal((await readRegistration(failing("GET x failed: HTTP 404"), "Demo")).complete, false);
  await assert.rejects(readRegistration(failing("GET x failed: HTTP 500"), "Demo"), /500/u);
  await assert.rejects(snapshotNugetRegistration(context([{ version: 1 }]), "Demo"), /Invalid NuGet/u);
  await assert.rejects(snapshotNugetRegistration(context([old, old]), "Demo"), /Duplicate NuGet version/u);
  const empty: ImporterContext = { now: new Date(), fetchText: async () => "{}" };
  await assert.rejects(snapshotNugetRegistration(empty, "Demo"), /Missing NuGet registration pages/u);
});
