import assert from "node:assert/strict";
import { test } from "node:test";

import { parseVers, VersError, versContains, versionScheme } from "../../src/vers/index.js";

function order(scheme: string, versions: string[]): string[] {
  const { compare } = versionScheme(scheme);
  return [...versions].sort((a, b) => compare(a, b));
}

test("deb ordering follows dpkg", () => {
  assert.deepEqual(order("deb", ["1.0-1", "1.0~rc1-1", "1:0.5-1", "1.0-1+deb12u1", "1.0-1~deb12u1", "1.0"]), [
    "1.0~rc1-1",
    "1.0",
    "1.0-1~deb12u1",
    "1.0-1",
    "1.0-1+deb12u1",
    "1:0.5-1",
  ]);
  assert.deepEqual(order("deb", ["3.0.13-0ubuntu3.5", "3.0.13-0ubuntu3.19", "3.0.2-0ubuntu1.18"]), [
    "3.0.2-0ubuntu1.18",
    "3.0.13-0ubuntu3.5",
    "3.0.13-0ubuntu3.19",
  ]);
  assert.equal(versionScheme("deb").compare("1.0-0", "1.0"), 0);
  assert.throws(() => versionScheme("deb").compare("not a version", "1.0"), VersError);
});

test("rpm ordering follows rpmvercmp", () => {
  assert.deepEqual(order("rpm", ["3.0.7-27.el9", "3.0.7-9.el9", "1:1.0-1.el9", "3.0.7~rc1-1.el9", "3.0.7^git1-1.el9"]), [
    "3.0.7~rc1-1.el9",
    "3.0.7-9.el9",
    "3.0.7-27.el9",
    "3.0.7^git1-1.el9",
    "1:1.0-1.el9",
  ]);
  assert.equal(versionScheme("rpm").compare("1.0-1.el9", "1.0-1.el9"), 0);
  assert.throws(() => versionScheme("rpm").compare("", "1.0"), VersError);
});

test("distro schemes work inside vers ranges", () => {
  assert.equal(versContains(parseVers("vers:deb/>=3.0.0-1~deb12u1|<3.1"), "3.0.11-1~deb12u2"), true);
  assert.equal(versContains(parseVers("vers:apk/3.3.7-r2|3.3.7-r3"), "3.3.7-r3"), true);
  assert.equal(versContains(parseVers("vers:apk/3.3.7-r2"), "3.3.7-r1"), false);
  assert.equal(versContains(parseVers("vers:rpm/>=3.0.7-1.el9|<3.1"), "3.0.7-27.el9_3"), true);
});
