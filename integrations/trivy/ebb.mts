#!/usr/bin/env -S node --experimental-strip-types --no-warnings
// Trivy plugin: scan with a full package listing, or read an existing JSON report, and pipe it into `ebb bridge trivy`.
import { execFileSync } from "node:child_process";

// Pinned Ebb invocation (supports local override via EBB_BIN). The release workflow stamps the released version.
const [command, ...ebb] = (process.env.EBB_BIN || "npx --yes @velella/ebb@0.3.0").split(/\s+/u);
const args = process.argv.slice(2);
// No Trivy subcommand ends in .json: that is a saved report. No arguments is `trivy ... --output plugin=ebb`.
const saved = args.length === 0 || args[0] === "-" || args[0]!.endsWith(".json");
if (args.length === 0 && process.stdin.isTTY) {
  console.error("usage: trivy ebb [image|fs] <target>, or trivy ebb <report.json>");
  process.exit(2);
}
const report = saved
  ? undefined
  : execFileSync("trivy", [...args, "--format", "json", "--list-all-pkgs"], {
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["inherit", "pipe", "inherit"],
    });
try {
  execFileSync(command!, [...ebb, "bridge", "trivy", ...(saved && args.length ? args : ["-"])], {
    input: report,
    stdio: [report ? "pipe" : "inherit", "inherit", "inherit"],
  });
} catch (error) {
  process.exitCode = (error as { status?: number }).status ?? 1;
}
