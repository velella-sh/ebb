#!/usr/bin/env -S node --experimental-strip-types --no-warnings
// Trivy plugin: scan with a full package listing and pipe the report into `ebb bridge trivy`.
import { execFileSync } from "node:child_process";

// Pinned Ebb invocation (supports local override via EBB_BIN).
const [command, ...ebb] = (process.env.EBB_BIN || "npx --yes @velella/ebb@0.2.1").split(/\s+/u);
const report = execFileSync("trivy", [...process.argv.slice(2), "--format", "json", "--list-all-pkgs"], {
  maxBuffer: 256 * 1024 * 1024,
  stdio: ["inherit", "pipe", "inherit"],
});
try {
  execFileSync(command!, [...ebb, "bridge", "trivy", "-"], { input: report, stdio: ["pipe", "inherit", "inherit"] });
} catch (error) {
  process.exitCode = (error as { status?: number }).status ?? 1;
}
