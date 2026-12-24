import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { packageTarball } from "../package-tarball.js";

const repoRoot = resolve(".");
const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";

test("the packed package returns Helm chart verdicts, ranges and evidence, and keeps undeclared charts distinct", () => {
  const temp = mkdtempSync(join(tmpdir(), "ebb-helm-charts-"));
  try {
    const tarball = packageTarball(repoRoot, temp);
    const app = join(temp, "app");
    mkdirSync(app);
    writeFileSync(join(app, "package.json"), '{"name":"ebb-helm-consumer","private":true,"type":"module"}\n');
    execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", "--ignore-scripts", tarball], {
      cwd: app,
      stdio: "pipe",
    });
    // The script is the one the release workflow runs against the same tarball and the published version.
    copyFileSync(join(repoRoot, "tests", "package-diet", "helm-charts.ts"), join(app, "helm-charts.ts"));
    const table = execFileSync(process.execPath, ["--experimental-strip-types", "helm-charts.ts"], {
      cwd: app,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${join(app, "node_modules", ".bin")}${process.platform === "win32" ? ";" : ":"}${process.env.PATH}`,
      },
    });
    assert.match(table, /loki-stack@2\.10\.3` \| deprecated \| vers:semver\/\*/);
    assert.match(table, /k8s-monitoring@4\.6\.2` \| ok /);
    assert.match(table, /loki@7\.7\.0` \| no-data \(undeclared\)/);
    assert.match(table, /helm-repository\/stable@1\.0\.0` \| end-of-life .* 2020-11-13/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
