import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { packageTarball } from "./package-tarball.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const repoRoot = resolve(".");
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

const consumer = `
import assert from "node:assert/strict";
import { requirementsOf, supports } from "@velella/ebb/compat";

const apiServer = "pkg:generic/kube-apiserver";
const kubelet = "pkg:generic/kubelet";
const kubeProxy = "pkg:generic/kube-proxy";
const kubectl = "pkg:generic/kubectl";

const rows = requirementsOf(apiServer, "1.38.0");
assert.equal(rows.length > 0, true);
assert.equal(rows.some((row) => row.requires.some(({ purl }) => purl === kubelet)), true);
assert.equal(rows.some((row) => row.requires.some(({ purl }) => purl === kubeProxy)), true);
assert.equal(rows.some((row) => row.requires.some(({ purl }) => purl === kubectl)), true);

const lastSkew = supports({
  apiServers: ["1.38.0"],
  components: [
    { purl: kubelet, version: "1.35.0" },
    { purl: kubeProxy, version: "1.35.0" },
    { purl: kubectl, version: "1.39.0" },
  ],
});
assert.equal(lastSkew.status, "supported");
assert.equal(lastSkew.schemaVersion, "ebb.kubernetes-compatibility.v1");
assert.equal(lastSkew.intersections.some(({ purl, vers }) => purl === kubelet && vers === "vers:semver/>=1.35.0|<1.39.0"), true);

const beyond = supports({
  apiServers: ["1.38.0"],
  components: [{ purl: kubelet, version: "1.34.0" }],
});
assert.equal(beyond.status, "not-supported");
assert.deepEqual(beyond.acceptedRowIds, []);

const beyondKubectl = supports({
  apiServers: ["1.38.0"],
  components: [{ purl: kubectl, version: "1.40.0" }],
});
assert.equal(beyondKubectl.status, "not-supported");

const rollingServer = "1.37.0";
const rollingValid = supports({
  apiServers: ["1.38.0", rollingServer],
  components: [
    { purl: kubelet, version: rollingServer },
    { purl: kubeProxy, version: "1.35.0" },
    { purl: kubectl, version: "1.38.0" },
  ],
});
assert.equal(rollingValid.status, "supported");
assert.equal(rollingValid.apiServerSkew.span, 1);
assert.equal(rollingValid.intersections.find(({ purl }) => purl === kubelet)?.vers, "vers:semver/>=1.35.0|<1.38.0");
assert.equal(rollingValid.intersections.find(({ purl }) => purl === kubectl)?.vers, "vers:semver/>=1.37.0|<1.39.0");

const rollingKubeletNewer = supports({
  apiServers: ["1.38.0", "1.37.0"],
  components: [{ purl: kubelet, version: "1.38.0" }],
});
assert.equal(rollingKubeletNewer.status, "not-supported");

const rollingKubectlNewer = supports({
  apiServers: ["1.38.0", "1.37.0"],
  components: [{ purl: kubectl, version: "1.39.0" }],
});
assert.equal(rollingKubectlNewer.status, "not-supported");

const unlisted = supports({
  apiServers: ["1.35.0"],
  components: [{ purl: kubelet, version: "1.33.0" }],
});
assert.equal(unlisted.status, "unknown");

const missingComponent = supports({
  apiServers: ["1.38.0"],
  components: [{ purl: "pkg:generic/etcd", version: "3.6.0" }],
});
assert.equal(missingComponent.status, "unknown");

console.log(JSON.stringify({
  schemaVersion: lastSkew.schemaVersion,
  requirements: rows.length,
  lastSkew: lastSkew.status,
  beyond: beyond.status,
  beyondKubectl: beyondKubectl.status,
  rollingValid: rollingValid.status,
  rollingKubeletNewer: rollingKubeletNewer.status,
  rollingKubectlNewer: rollingKubectlNewer.status,
  unlisted: unlisted.status,
  missingComponent: missingComponent.status,
}));
`;

describe("packed package evaluates directional Kubernetes compatibility offline", () => {
  it("runs supports() and requirementsOf() against the clean packed candidate and matching data", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-kubernetes-compatibility-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({
          name: "ebb-kubernetes-compatibility-consumer",
          version: "1.0.0",
          private: true,
          type: "module",
        }),
      );
      execFileSync(npmCmd, ["install", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      const manifest = JSON.parse(readFileSync(join(app, "node_modules/@velella/ebb/package.json"), "utf8")) as {
        version: string;
      };
      writeFileSync(join(app, "consumer.mjs"), consumer);
      const output = JSON.parse(execFileSync(process.execPath, ["consumer.mjs"], { cwd: app, encoding: "utf8" })) as {
        schemaVersion: string;
        requirements: number;
        lastSkew: string;
        beyond: string;
        beyondKubectl: string;
        rollingValid: string;
        rollingKubeletNewer: string;
        rollingKubectlNewer: string;
        unlisted: string;
        missingComponent: string;
      };
      assert.deepEqual(
        {
          schemaVersion: output.schemaVersion,
          lastSkew: output.lastSkew,
          beyond: output.beyond,
          beyondKubectl: output.beyondKubectl,
          rollingValid: output.rollingValid,
          rollingKubeletNewer: output.rollingKubeletNewer,
          rollingKubectlNewer: output.rollingKubectlNewer,
          unlisted: output.unlisted,
          missingComponent: output.missingComponent,
        },
        {
          schemaVersion: "ebb.kubernetes-compatibility.v1",
          lastSkew: "supported",
          beyond: "not-supported",
          beyondKubectl: "not-supported",
          rollingValid: "supported",
          rollingKubeletNewer: "not-supported",
          rollingKubectlNewer: "not-supported",
          unlisted: "unknown",
          missingComponent: "unknown",
        },
      );
      assert.equal(output.requirements > 0, true);

      const repository = process.env.GITHUB_REPOSITORY ?? "velella-sh/ebb";
      const server = process.env.GITHUB_SERVER_URL ?? "https://github.com";
      const runUrl = process.env.GITHUB_RUN_ID
        ? `${server}/${repository}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : null;
      const commit =
        process.env.GITHUB_SHA ??
        execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
      const report = {
        schemaVersion: "ebb.kubernetes-compatibility.report.v1",
        runUrl,
        commit,
        version: manifest.version,
        dataVersion: manifest.version,
        artifactDigests: {
          tarball: sha256(readFileSync(tarball)),
          table: sha256(readFileSync(resolve(repoRoot, "registry/tables/kubernetes-compatibility.compat.json"))),
          selection: sha256(readFileSync(resolve(repoRoot, "tools/importers/selection/kubernetes-compatibility.json"))),
        },
        cases: [
          { id: "kubelet-last-permitted-skew", category: "positive", result: "pass" },
          { id: "kubelet-one-minor-beyond", category: "negative", result: "pass" },
          { id: "kubectl-one-minor-beyond", category: "negative", result: "pass" },
          { id: "rolling-upgrade-mixed-api-servers", category: "positive", result: "pass" },
          { id: "rolling-upgrade-kubelet-too-new", category: "negative", result: "pass" },
          { id: "rolling-upgrade-kubectl-too-new", category: "negative", result: "pass" },
          { id: "unlisted-release", category: "uncertain", result: "pass" },
          { id: "missing-component", category: "uncertain", result: "pass" },
        ],
        result: "pass",
      };
      const reportPath = join(tempRoot, "kubernetes-compatibility-report.json");
      writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
      const written = JSON.parse(readFileSync(reportPath, "utf8")) as typeof report;
      assert.equal(written.result, "pass");
      assert.equal(written.version, manifest.version);
      assert.equal(written.dataVersion, manifest.version);
      assert.match(written.commit, /^[a-f0-9]{40}$/u);
      assert.equal(
        written.runUrl === null || /^https:\/\/github\.com\/.+\/actions\/runs\/\d+$/u.test(written.runUrl),
        true,
      );
      for (const digest of Object.values(written.artifactDigests)) assert.match(digest, /^[a-f0-9]{64}$/u);
      assert.ok(written.cases.some(({ category }) => category === "positive"));
      assert.ok(written.cases.some(({ category }) => category === "negative"));
      assert.ok(written.cases.some(({ category }) => category === "uncertain"));
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
