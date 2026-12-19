import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { capturePypiObservations, type PypiObservations } from "../../tools/importers/pypi-audit.js";
import type { ImporterContext } from "../../tools/importers/types.js";
import type { TopList } from "../../tools/coverage/top-lists.js";

const selection = (names: string[]): TopList => ({
  registry: "pypi",
  sourceUrl: "https://example.com/top.json",
  sourceDate: "2026-12-01",
  fetchedAt: "2026-12-02T00:00:00Z",
  sha256: "a".repeat(64),
  packages: names.map((name, index) => ({ name, rank: index + 1 })),
});

const release = (name: string) => JSON.stringify({ info: { name, version: "1.0", classifiers: [] }, urls: [] });
const simple = (name: string, status?: string) =>
  JSON.stringify({ name, ...(status && { "project-status": { status } }) });

function context(handler: (url: string) => string): ImporterContext {
  return { now: new Date("2026-12-09T00:00:00Z"), fetchText: async (url) => handler(url) };
}

async function withDir(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "ebb-pypi-audit-"));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("captures evidence and status per package and records errors without stopping", async () => {
  await withDir(async (dir) => {
    const output = join(dir, "obs.json");
    const ctx = context((url) => {
      if (url.includes("/pypi/broken/")) throw new Error("boom json");
      if (url.includes("/simple/broken/")) throw new Error("boom simple");
      if (url.includes("/pypi/")) return release(url.split("/")[4]!);
      return simple(url.split("/")[4]!, url.includes("/old/") ? "archived" : undefined);
    });
    await capturePypiObservations(selection(["good", "old", "broken"]), ctx, output, { child: "parent" });
    const saved = JSON.parse(await readFile(output, "utf8")) as PypiObservations;
    assert.equal(saved.date, "2026-12-09");
    assert.equal(saved.selectionSha256, "a".repeat(64));
    assert.deepEqual(saved.selection, {
      sourceUrl: "https://example.com/top.json",
      sourceDate: "2026-12-01",
      fetchedAt: "2026-12-02T00:00:00Z",
      count: 3,
    });
    assert.deepEqual(saved.dependencyParents, { child: "parent" });
    assert.deepEqual(
      saved.observations.map(({ name, status }) => [name, status]),
      [
        ["good", "active"],
        ["old", "archived"],
        ["broken", undefined],
      ],
    );
    assert.equal(saved.observations[0]!.evidence?.version, "1.0");
    assert.deepEqual(saved.observations[2]!.errors, ["boom json", "boom simple"]);
  });
});

test("resumes from a checkpoint and rejects one for a different ranking", async () => {
  await withDir(async (dir) => {
    const output = join(dir, "obs.json");
    const resumed: PypiObservations = {
      date: "2026-12-01",
      selectionSha256: "a".repeat(64),
      observations: [{ name: "one", status: "active" }],
    };
    await writeFile(output, JSON.stringify(resumed));
    const seen: string[] = [];
    await capturePypiObservations(
      selection(["one", "two"]),
      context((url) => {
        seen.push(url);
        return url.includes("/pypi/") ? release("two") : simple("two");
      }),
      output,
    );
    assert.ok(seen.every((url) => url.includes("/two/")));
    const saved = JSON.parse(await readFile(output, "utf8")) as PypiObservations;
    assert.equal(saved.date, "2026-12-01");
    assert.deepEqual(
      saved.observations.map(({ name }) => name),
      ["one", "two"],
    );

    await assert.rejects(
      capturePypiObservations(
        selection(["zzz"]),
        context(() => ""),
        output,
      ),
      /does not match the pinned ranking prefix/,
    );
    await writeFile(output, JSON.stringify({ ...resumed, date: "yesterday" }));
    await assert.rejects(
      capturePypiObservations(
        selection(["one"]),
        context(() => ""),
        output,
      ),
      /does not match/,
    );
    await writeFile(output, "{bad json");
    await assert.rejects(
      capturePypiObservations(
        selection(["one"]),
        context(() => ""),
        output,
      ),
      SyntaxError,
    );
  });
});

test("a paused scan aborts but still saves the work done so far", async () => {
  await withDir(async (dir) => {
    const output = join(dir, "obs.json");
    const ctx = context((url) => {
      if (url.includes("/second/")) throw new Error("PyPI scan paused: GET failed: HTTP 429");
      return url.includes("/pypi/") ? release(url.split("/")[4]!) : simple(url.split("/")[4]!);
    });
    await assert.rejects(capturePypiObservations(selection(["first", "second"]), ctx, output), /scan paused/);
    const saved = JSON.parse(await readFile(output, "utf8")) as PypiObservations;
    assert.deepEqual(
      saved.observations.map(({ name }) => name),
      ["first"],
    );
    const statusPause = context((url) => {
      if (url.includes("/simple/")) throw new Error("Registry scan paused: slow down");
      return release("third");
    });
    await assert.rejects(
      capturePypiObservations(selection(["first", "third"]), statusPause, output),
      /Registry scan paused/,
    );
  });
});

test("checkpoints are flushed every fifty observations", async () => {
  await withDir(async (dir) => {
    const output = join(dir, "obs.json");
    const names = Array.from({ length: 51 }, (_, index) => `pkg${index}`);
    await capturePypiObservations(
      selection(names),
      context((url) => (url.includes("/pypi/") ? release(url.split("/")[4]!) : simple(url.split("/")[4]!))),
      output,
    );
    const saved = JSON.parse(await readFile(output, "utf8")) as PypiObservations;
    assert.equal(saved.observations.length, 51);
  });
});
