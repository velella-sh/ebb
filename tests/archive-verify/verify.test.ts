import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createArchiveVerifier } from "../../tools/sources/archive-verify.js";

const source = "https://nodejs.org/en/about/previous-releases";
const capture = `https://web.archive.org/web/20261106092546/${source}`;
const closest = await readFile("tests/archive-verify/fixtures/closest.json", "utf8");
const empty = await readFile("tests/archive-verify/fixtures/no-capture.json", "utf8");
const sleepFn = async () => {};
const memento = "Fri, 06 Nov 2026 09:25:46 GMT";

function replay(url = capture, headers = { "Memento-Datetime": memento }): Response {
  const response = new Response(null, { headers });
  Object.defineProperty(response, "url", { value: url });
  return response;
}

test("classifies a listed exact archive, a nearest capture, and an empty index result", async () => {
  const verify = await createArchiveVerifier({
    sleepFn,
    fetchFn: async (url) => {
      if (String(url) === capture) return replay();
      const target = new URL(String(url)).searchParams.get("url");
      return new Response(target === "https://example.com/uncaptured" ? empty : closest);
    },
  });
  assert.deepEqual(await verify(source, "2026-11-07", capture), {
    kind: "exact",
    archiveUrl: capture,
    archivedAt: "2026-11-06",
    timestamp: "20261106092546",
  });
  assert.deepEqual(await verify(source, "2026-11-07", capture.replace("092546", "000000")), {
    kind: "nearest",
    daysAway: 1,
    archiveUrl: capture,
    archivedAt: "2026-11-06",
    timestamp: "20261106092546",
  });
  assert.deepEqual(await verify("https://example.com/uncaptured", "2026-11-07"), { kind: "none" });
});

test("honors Retry-After, checks the index after a submission, and resumes a completed lookup", async () => {
  const temp = await mkdtemp(join(tmpdir(), "ebb-archive-verify-"));
  try {
    const progressPath = join(temp, "progress.json");
    const waits: number[] = [];
    let requests = 0;
    let submitted = false;
    const verify = await createArchiveVerifier({
      progressPath,
      requestsPerMinute: 12,
      sleepFn: async (delay) => {
        waits.push(delay);
      },
      fetchFn: async (url) => {
        requests++;
        if (String(url) === capture) return replay();
        if (requests === 1) return new Response(null, { status: 429, headers: { "Retry-After": "7" } });
        return new Response(submitted ? closest : empty);
      },
      requestCapture: async (url) => {
        assert.equal(url, source);
        submitted = true;
      },
    });
    assert.equal((await verify(source, "2026-11-07", undefined, true)).kind, "nearest");
    assert.equal(requests, 4);
    assert.ok(waits.includes(7_000));
    assert.ok(waits.includes(5_000));
    const resume = await createArchiveVerifier({
      progressPath,
      fetchFn: async () => assert.fail("already in the progress file"),
    });
    assert.deepEqual(await resume(source, "2026-11-07"), await verify(source, "2026-11-07"));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test("refuses synthetic and unrelated capture rows without requesting a new capture", async () => {
  const unrelated = closest.replaceAll(source, "https://example.com/elsewhere");
  const synthetic = closest.replace("092546", "000000");
  const unsecured = closest.replaceAll(source, source.replace("https:", "http:"));
  for (const body of [unrelated, synthetic, unsecured]) {
    const verify = await createArchiveVerifier({
      fetchFn: async () => new Response(body),
      requestCapture: async () => assert.fail("returned rows do not prove the archive has no capture"),
    });
    await assert.rejects(verify(source, "2026-11-07", undefined, true), /rows without a verified capture/);
  }
});

test("refuses an indexed capture if replay changes the URL or does not confirm the capture instant", async () => {
  for (const response of [
    replay(capture.replace(source, "https://example.com/elsewhere")),
    replay(capture, { "Memento-Datetime": memento.replace("09:25:46", "09:25:47") }),
    new Response(null, { status: 302, headers: { Location: capture.replace("092546", "092547") } }),
  ]) {
    const verify = await createArchiveVerifier({
      sleepFn,
      fetchFn: async (url, init) => {
        if (String(url) !== capture) return new Response(closest);
        assert.equal(init?.redirect, "manual");
        return response;
      },
    });
    await assert.rejects(verify(source, "2026-11-07"), /rows without a verified capture/);
  }
});
