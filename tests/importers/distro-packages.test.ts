import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";

import {
  apkbuildVersion,
  distroPackagesImporter,
  type DistroSelection,
} from "../../tools/importers/distro-packages.js";
import { execute } from "../../tools/importers/run.js";

const recording = resolve("tests/importers/recordings/distro-packages.json");

async function selection(): Promise<DistroSelection> {
  return JSON.parse(await readFile("tools/importers/selection/distro-top.json", "utf8")) as DistroSelection;
}

test("drafts package lifecycle rules for every distribution from the recording", async () => {
  const drafts = await execute(distroPackagesImporter(await selection()), { replay: recording });
  assert.equal(drafts.rules.length, 119);
  const byType = new Map<string, number>();
  for (const rule of drafts.rules) {
    const type = rule.purl.split("/")[0]!;
    byType.set(type, (byType.get(type) ?? 0) + 1);
    assert.equal(rule.ecosystem, "distro");
    assert.equal(rule.provenance.importer, "distro-packages");
    assert.ok(rule.deadline, `${rule.id} has a deadline`);
    assert.ok(rule.vers.startsWith(`vers:${{ "pkg:deb": "deb", "pkg:apk": "apk", "pkg:rpm": "rpm" }[type]!}/`));
  }
  assert.deepEqual([...byType].sort(), [
    ["pkg:apk", 36],
    ["pkg:deb", 60],
    ["pkg:rpm", 23],
  ]);
  for (const namespace of ["debian", "ubuntu", "alpine", "redhat"]) {
    assert.ok(
      drafts.rules.some((rule) => rule.purl.includes(`/${namespace}/`)),
      `${namespace} has rules`,
    );
  }
});

test("reads the package version from an APKBUILD", () => {
  assert.equal(apkbuildVersion("pkgname=apt\npkgver=2.9.16\npkgrel=0\n"), "2.9.16-r0");
  assert.equal(apkbuildVersion("pkgname=x\n"), undefined);
});
