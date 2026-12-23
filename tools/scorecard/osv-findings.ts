import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, run, sha256 } from "../process/exec.ts";

// Scorecard v5.7.0 embeds OSV-Scanner v2.7.1. Digests come from that release's SHA256SUMS.
const version = "v2.7.1";
const platforms: Record<string, [string, string]> = {
  "darwin/arm64": ["darwin_arm64", "b22c02877a811c8f78956e8643efa554932b7378f590d13f8e97d4e9448a29f3"],
  "darwin/x64": ["darwin_amd64", "b8420d5485ba792626315f1bf9a5a2046e971d38eea75bf9090c38852dbc3b1b"],
  "linux/arm64": ["linux_arm64", "983d22fbad9724514e3fcc6acc83b5fa64c5ffa6b0d9f510028f22c1b223ff81"],
  "linux/x64": ["linux_amd64", "fb7dab19a8bd9bbe5c3189f09d4b7ee1820c9553a23bac202648a56efd2f6ee8"],
};
const [platform, checksum] = platforms[`${process.platform}/${process.arch}`] ?? [];
check(platform, "Unsupported OSV-Scanner platform");
const scratch = mkdtempSync(join(tmpdir(), "ebb-osv-"));
try {
  const scanner = join(scratch, "osv-scanner");
  const url = `https://github.com/google/osv-scanner/releases/download/${version}/osv-scanner_${platform}`;
  run("curl", ["--fail", "--silent", "--show-error", "--location", url, "-o", scanner]);
  check(sha256(scanner) === checksum, "OSV-Scanner checksum does not match.");
  chmodSync(scanner, 0o755);
  run(scanner, ["scan", "source", "--recursive", "--format", "json", ...process.argv.slice(2), "."]);
} catch (error) {
  // Findings exit nonzero; keep the scanner's own status.
  process.exitCode = (error as { status?: number }).status ?? 2;
  if (!(error as { status?: number }).status) console.error((error as Error).message);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
