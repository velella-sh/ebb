import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("the conformance asset builds a checksummed archive with the suite files", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "ebb-conformance-asset-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  execFileSync(process.execPath, ["--experimental-strip-types", "tools/conformance/conformance-asset.ts", temp]);
  const names = (await readdir(temp)).sort();
  assert.equal(names.length, 2);
  const [archive, sum] = names as [string, string];
  assert.match(archive, /^ebb-conformance-.+\.tar\.gz$/u);
  const checksum = createHash("sha256")
    .update(await readFile(join(temp, archive)))
    .digest("hex");
  assert.equal(await readFile(join(temp, sum), "utf8"), `${checksum}  ${archive}\n`);
  const listing = execFileSync("tar", ["-tzf", join(temp, archive)], { encoding: "utf8" });
  assert.match(listing, /^conformance\/vectors\/matching\.json$/mu);
  assert.match(listing, /^schemas\/lifecycle\/document\.schema\.json$/mu);
});
