import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";
import { createHash } from "node:crypto";
import type { RegistryV2 } from "../../src/registry.js";

import {
  apkbuildVersion,
  distroPackagesImporter,
  type DistroSelection,
} from "../../tools/importers/distro-packages.js";
import { execute } from "../../tools/importers/run.js";
import { vendorFeedClaim } from "../../tools/rule-checks/machine/vendor-feed.js";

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

test("replays Alpine community rules using the repository cutoff and all cited APKBUILD captures", async () => {
  const registry = JSON.parse(await readFile("registry/distro.json", "utf8")) as RegistryV2;
  const rule = registry.rules.find(({ id }) => id === "distro.alpine.apt.eol-2027-05-01")!;
  const captures = new Map(
    await Promise.all(
      rule.sources.map(async ({ archiveUrl, archivedAt }) => {
        const url = archiveUrl!;
        const body = await readFile(url.slice(url.indexOf("importer-evidence/")), "utf8");
        return [url, { url, at: archivedAt!, body, sha256: createHash("sha256").update(body).digest("hex") }] as const;
      }),
    ),
  );
  assert.equal(rule.vers, "vers:apk/3.2.1-r0");
  assert.equal(vendorFeedClaim(rule, captures)?.date, true);
  assert.equal(vendorFeedClaim({ ...rule, deadline: "2028-11-01" }, captures), undefined);
  assert.equal(vendorFeedClaim({ ...rule, vers: "vers:apk/3.2.1-r1" }, captures), undefined);
  captures.delete(rule.sources[1]!.archiveUrl!);
  assert.equal(vendorFeedClaim(rule, captures), undefined);
});

test("Red Hat package claims require both archived sources and the exact affected builds and date", async () => {
  const registry = JSON.parse(await readFile("registry/distro.json", "utf8")) as RegistryV2;
  const rule = registry.rules.find(({ id }) => id === "distro.redhat.bash.eos-2032-05-31")!;
  const captures = new Map(
    await Promise.all(
      rule.sources.map(async ({ archiveUrl, archivedAt }) => {
        const url = archiveUrl!;
        const path = url.slice(url.indexOf("importer-evidence/"));
        const body = await readFile(path, "utf8");
        return [url, { url, at: archivedAt!, body, sha256: createHash("sha256").update(body).digest("hex") }] as const;
      }),
    ),
  );
  assert.equal(vendorFeedClaim(rule, captures)?.date, true);
  assert.equal(vendorFeedClaim({ ...rule, deadline: "2032-06-01" }, captures), undefined);
  assert.equal(vendorFeedClaim({ ...rule, vers: "vers:rpm/5.1.8-7.el9_1" }, captures), undefined);
  captures.delete(rule.sources[1]!.archiveUrl!);
  assert.equal(vendorFeedClaim(rule, captures), undefined);
});
