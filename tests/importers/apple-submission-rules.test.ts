import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { check, timeline } from "../../src/index.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import {
  applyNotices,
  BASELINE_PATH,
  collect,
  COVERAGE_PATH,
  coverageReport,
  parseNotices,
  RECORDING_PATH,
  SELECTION_PATH,
  type Selection,
} from "../../tools/importers/apple-submission-rules.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";

const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
const selection = await json<Selection>(SELECTION_PATH);
const recording = await readRecording(RECORDING_PATH);
const { rules } = await json<{ rules: RegistryV2Rule[] }>("registry/swift.json");
const platforms = ["ios", "ipados", "tvos", "visionos", "watchos"];

const article = (text: string, id = "20260428a") =>
  `<article class="x" id="${id}"><h2>SDK</h2><p>${text}</p></article>`;
const notice = (date: string, sdks = "<a>iOS&nbsp;26</a>, or <a>tvOS 26</a>") =>
  article(
    `Since ${date} Apps uploaded to App&nbsp;Store&nbsp;Connect must be built with Xcode 26 or later using an SDK for ${sdks}.`,
  );

describe("Apple submission rules", () => {
  it("replays the frozen cohort without changing data", async () => {
    const page = await collect(replayContext(recording));
    const applied = applyNotices(rules, page.notices, selection.capturedAt, selection.archiveUrl);
    assert.deepEqual(applied.changed, []);
    assert.deepEqual(
      selection.eligibleKeys,
      platforms.map((name) => `${name}-sdk@26`),
    );
    const report = coverageReport(selection, applied, page.unresolved, await json(BASELINE_PATH), true);
    assert.deepEqual(report, await json(COVERAGE_PATH));
    for (const input of selection.inputs!) {
      const saved = recording.responses.find(({ url }) => url === input.url)!;
      assert.equal(createHash("sha256").update(saved.body!).digest("hex"), input.sha256);
    }
  });

  it("blocks new uploads and updates on the stated platform and date only", () => {
    for (const name of platforms) {
      const status = (version: string, asOf: string) =>
        timeline(`pkg:generic/${name}-sdk`, version, { asOf }).operations.map((item) => [item.operation, item.status]);
      assert.deepEqual(status("18.0.0", "2026-04-27"), [
        ["create", "available"],
        ["update", "available"],
      ]);
      // No use or invoke state: installed apps are not affected.
      assert.deepEqual(status("18.0.0", "2026-04-28"), [
        ["create", "blocked"],
        ["update", "blocked"],
      ]);
      assert.deepEqual(status("26.0.0", "2026-04-28"), []);
    }
    assert.equal(check("pkg:generic/macos-sdk", "15.0.0", { asOf: "2026-12-23" }).matches.length, 0);
  });

  it("revises a deferred date, keeps the earlier claim and skips an unnamed platform", () => {
    const moved = parseNotices(notice("June 1, 2026"));
    const applied = applyNotices(rules, moved.notices, "2026-05-01");
    assert.equal(applied.changed.length, 2);
    const tvos = applied.rules.find(({ id }) => id === "swift.app-store.tvos-sdk-below-26")!;
    assert.equal(tvos.deadline, "2026-06-01");
    assert.deepEqual(tvos["x-apple-submission"], {
      superseded: [{ deadline: "2026-04-28", replacedAt: "2026-05-01" }],
    });
    const before = timeline("pkg:generic/tvos-sdk", "18.0.0", { asOf: "2026-05-01", rules: applied.rules });
    assert.equal(before.operations[0]!.status, "available");
    const excluded = (list: readonly RegistryV2Rule[]) =>
      list.find(({ id }) => id === "swift.app-store.watchos-sdk-below-26");
    assert.equal(excluded(applied.rules), excluded(rules));
    assert.deepEqual(applyNotices(applied.rules, moved.notices, "2026-05-02").changed, []);
  });

  it("promotes nothing it cannot read", () => {
    assert.throws(() => parseNotices("<html></html>"), /Partial response/);
    const page = parseNotices(notice("April 28, 2026") + article("Apps must be built with Xcode 27 soon.", "new"));
    assert.deepEqual(
      page.unresolved.map(({ key }) => key),
      ["new"],
    );
    const next = parseNotices(notice("April 28, 2027", "iOS 27"));
    const applied = applyNotices(rules, next.notices, "2026-12-23");
    assert.deepEqual(applied.changed, []);
    assert.deepEqual(
      applied.unresolved.map(({ key }) => key),
      ["ios-sdk@27"],
    );
  });
});
