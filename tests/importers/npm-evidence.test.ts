import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { npmSelectionImporter } from "../../tools/importers/npm-versions.js";
import { recordingContext, writeRecording } from "../../tools/importers/recording.js";
import { promoteDrafts } from "../../tools/importers/promote.js";
import { runImporter } from "../../tools/importers/run.js";
import { ImporterError } from "../../tools/importers/types.js";
import { prepareNpmEvidence } from "../../tools/safety/npm-evidence.js";

test("the promotion pipeline verifies one bounded npm draft against its capture, archive and cases", async () => {
  const temp = await mkdtemp(join(tmpdir(), "ebb-npm-evidence-"));
  const day = "2026-12-09";
  const git = (...args: string[]) => execFileSync("git", args, { cwd: temp, encoding: "utf8" }).trim();
  try {
    git("init", "--quiet");
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "commit",
      "--quiet",
      "--allow-empty",
      "-m",
      "base",
    );
    await mkdir(join(temp, "cases"));
    await writeFile(join(temp, "cases/npm.json"), '{"cases":[]}');
    const recorder = recordingContext({
      now: new Date(day),
      async fetchText(url) {
        const name = new URL(url).pathname.slice(1);
        if (!["example", "dated"].includes(name)) throw new ImporterError("HTTP 404");
        const deprecated = name === "dated" ? "Deprecated in March 2025." : "Unsupported";
        return JSON.stringify({
          url,
          upstreamSha256: "a".repeat(64),
          name,
          "dist-tags": { latest: "2.0.0" },
          versions: { "1.0.0": {}, "2.0.0": { deprecated } },
        });
      },
    });
    const drafts = await runImporter(npmSelectionImporter("latest", ["example", "dated"]), recorder.context);
    const id = "npm.package.example.deprecated";
    const datedId = "npm.package.dated.deprecated";
    await writeRecording(join(temp, "registry-evidence.json"), recorder.recording(drafts.importer));
    const registry = { schemaVersion: "ebb.registry.v2", ecosystem: "npm", rules: [] } as const;
    const prepared = await prepareNpmEvidence(temp, temp, drafts, [id, datedId], day, { ...registry, rules: [] });
    assert.ok(prepared.failed[datedId]?.["deadline-evidence"]);
    assert.ok(!prepared.drafts.rules.some((rule) => rule.id === datedId));
    const result = await promoteDrafts(
      temp,
      { ...registry, rules: [] },
      prepared.drafts,
      [id],
      day,
      [],
      prepared.validation,
    );
    assert.deepEqual(result.failed, {});
    assert.deepEqual(result.promoted, [id]);
    assert.deepEqual(result.registry.rules[0]?.noDeadline, {
      reason: "vendor-gives-no-date",
      source: "https://registry.npmjs.org/example",
      checkedAt: day,
    });
    const reference = result.registry.rules[0]?.sources[0]?.archiveUrl;
    assert.ok(reference);
    const [, rev, path] = /\/([a-f0-9]{40})\/(importer-evidence\/npm-full\/.+)$/u.exec(reference)!;
    assert.equal(git("rev-parse", `${rev}^`), git("rev-parse", "HEAD"));
    assert.deepEqual(JSON.parse(git("show", `${rev}:${path}`)).versions, {
      "1.0.0": {},
      "2.0.0": { deprecated: "Unsupported" },
    });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
