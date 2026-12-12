import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { readSiteRegistries, readSiteRelease } from "../../tools/site-data/release.js";

async function fixture(run: (input: { bundlePath: string; signaturePath: string; sha256: string }) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "ebb-release-"));
  try {
    const bundlePath = join(dir, "bundle.json");
    const signaturePath = join(dir, "bundle.sig");
    const bytes = Buffer.from('{"not":"a bundle"}');
    await writeFile(bundlePath, bytes);
    await writeFile(signaturePath, "{}");
    await run({ bundlePath, signaturePath, sha256: createHash("sha256").update(bytes).digest("hex") });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("a malformed or mismatched SHA-256 is rejected before verification", async () => {
  await fixture(async (paths) => {
    await assert.rejects(
      readSiteRegistries({ ...paths, version: "2026.12.1", sha256: "0".repeat(64) }),
      /SHA-256 mismatch: expected 0{64}/,
    );
    await assert.rejects(readSiteRelease({ ...paths, version: "2026.12.1", sha256: "ABC" }), /SHA-256 mismatch/);
  });
});

test("an unsigned bundle with a matching digest fails signature verification", async () => {
  await fixture(async (paths) => {
    await assert.rejects(readSiteRegistries({ ...paths, version: "2026.12.1" }));
  });
});

test("the historical verifier is limited to the pinned release", async () => {
  await fixture(async (paths) => {
    await assert.rejects(
      readSiteRegistries({ ...paths, version: "2026.12.1", historicalVerifier: "/nonexistent" }),
      /only allowed for the pinned 2026.11.11/,
    );
    await assert.rejects(
      readSiteRelease({ ...paths, version: "2026.11.11", historicalVerifier: "/nonexistent" }),
      /only allowed for the pinned 2026.11.11/,
    );
  });
});
