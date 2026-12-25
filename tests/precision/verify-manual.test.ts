import assert from "node:assert/strict";
import { test } from "node:test";

import type { RegistryV2Rule as Rule } from "../../src/registry.js";
import {
  kubernetesRemoval,
  pypiStates,
  pythonListed,
  shape,
  verifyManual,
} from "../../tools/precision/verify-manual.js";

const rule = (value: Partial<Rule>) =>
  ({ id: "x", title: "", event: "deprecated", sources: [], provenance: {}, ...value }) as unknown as Rule;
const pages = (bodies: Record<string, string>) => async (url: string) => {
  const body = bodies[url];
  if (body === undefined) throw Error("Unavailable");
  return body;
};

test("dates a backported Node.js deprecation by the first release that shipped it", async () => {
  const read = pages({
    "https://nodejs.org/api/deprecations.json": JSON.stringify({
      miscs: [
        {
          textRaw: "DEP0180: `fs.Stats` constructor",
          meta: {
            changes: [
              { version: "v22.0.0", description: "Runtime deprecation." },
              { version: "v20.13.0", description: "Documentation-only deprecation." },
            ],
          },
        },
      ],
    }),
    "https://nodejs.org/download/release/index.json": JSON.stringify([
      { version: "v22.0.0", date: "2024-04-24" },
      { version: "v20.13.0", date: "2024-05-07" },
    ]),
  });
  const claim = (vers: string) =>
    verifyManual(
      rule({ id: "nodejs.symbol.fs.stats", purl: "pkg:github/nodejs/node", vers, deadline: "2024-04-24" }),
      read,
    );
  assert.equal(await claim("vers:semver/>=20.13.0|<21.0.0|>=22.0.0"), "agree");
  assert.equal(await claim("vers:semver/>=22.0.0"), "disagree");
});

test("reads a release line's end from the vendor's table and never invents a disagreement", async () => {
  const url = "https://www.php.net/eol.php";
  const read = pages({
    [url]:
      "<table><tr><th>Branch</th><th>Date</th></tr><tr><td>7.4</td><td>28 Nov 2022 (4 years ago)</td></tr></table>",
  });
  const php = (vers: string, deadline: string) =>
    rule({ purl: "pkg:generic/php", vers, event: "end-of-life", deadline, sources: [{ url } as Rule["sources"][0]] });
  assert.equal(await verifyManual(php("vers:semver/>=7.4.0|<7.5.0", "2022-11-28"), read), "agree");
  assert.equal(await verifyManual(php("vers:semver/>=7.4.0|<7.5.0", "2022-11-29"), read), "disagree");
  assert.equal(await verifyManual(php("vers:semver/>=5.6.0|<5.7.0", "2018-12-31"), read), undefined);
});

test("leaves imported rules to their own verifiers", async () => {
  const imported = rule({ purl: "pkg:generic/php", provenance: { importer: "php-2" } as Rule["provenance"] });
  assert.equal(await verifyManual(imported, pages({})), undefined);
});

test("accepts a What's New entry only outside the pending-removal lists", () => {
  const symbol = rule({ id: "python.symbol.datetime.utcnow" });
  const page = (id: string) =>
    `<section id="deprecated"><section id="${id}"><ul><li>datetime: utcnow()</li></ul></section></section>`;
  assert.equal(pythonListed(symbol, page("new")), true);
  assert.equal(pythonListed(symbol, page("pending-removal-in-python-3-14")), false);
});

test("finds the release that stopped serving a Kubernetes API", () => {
  const api = rule({
    purl: "pkg:generic/kubernetes/rbac.authorization.k8s.io/Role",
    title: "Role rbac.authorization.k8s.io/v1beta1 is no longer served",
  });
  const guide =
    "<p>The <strong>rbac.authorization.k8s.io/v1beta1</strong> API version of ClusterRole, ClusterRoleBinding, Role, and RoleBinding is no longer served as of v1.22.</p>";
  assert.equal(kubernetesRemoval(api, guide), "22");
});

test("counts only what a PyPI project says about itself", () => {
  assert.equal(pypiStates("ghops", "end-of-life", "This package is deprecated and no longer maintained."), true);
  assert.equal(pypiStates("ghops", "deprecated", "Works around the deprecated distutils module."), false);
});

test("groups a rule by the shape of its first source", () => {
  const at = (url: string) => shape(rule({ sources: [{ url } as Rule["sources"][0]] }));
  assert.equal(at("https://pypi.org/project/ghops/"), "package-registry");
  assert.equal(at("https://ubuntu.com/about/release-cycle"), "lifecycle-page");
});
