#!/usr/bin/env -S node --experimental-strip-types --no-warnings
// Scan a target with Grype and bridge the report to Ebb.
import { execFileSync } from "node:child_process";

const scan = [process.argv[2] || ".", "-o", "json"];
const [command, ...ebb] = (process.env.EBB_BIN || "npx --yes @velella/ebb@0.2.1").split(/\s+/u);
const report = execFileSync("grype", scan, { maxBuffer: 256 * 1024 * 1024, stdio: ["inherit", "pipe", "inherit"] });
try {
  execFileSync(command!, [...ebb, "bridge", "grype", "-"], { input: report, stdio: ["pipe", "inherit", "inherit"] });
} catch (error) {
  process.exitCode = (error as { status?: number }).status ?? 1;
}
