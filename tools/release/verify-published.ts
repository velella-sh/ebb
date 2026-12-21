/** Verify the published release from a clean directory. Success is reported only when every step passes. */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export interface Step {
  name: string;
  argv: string[];
  cwd?: string;
}

export interface StepResult {
  name: string;
  ok: boolean;
  detail: string;
}

export type Exec = (step: Step) => { status: number | null; output: string };

export function steps(version: string, repository: string, tag: string, clean: string): Step[] {
  const tarball = `velella-ebb-${version}.tgz`;
  const github = join(clean, "github");
  return [
    {
      name: "npm install",
      argv: [
        "npm",
        "install",
        `@velella/ebb@${version}`,
        "--save-exact",
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
      ],
      cwd: clean,
    },
    { name: "npm pack", argv: ["npm", "pack", `@velella/ebb@${version}`, "--pack-destination", clean] },
    {
      name: "acceptance keys",
      argv: [
        "node",
        "dist/tools/release/accept.js",
        "readiness.json",
        join(clean, tarball),
        join(clean, "acceptance.json"),
      ],
    },
    {
      name: "npm registry",
      argv: ["curl", "-fsS", "-o", "/dev/null", `https://registry.npmjs.org/@velella%2Febb/${version}`],
    },
    { name: "GitHub, npm and homepage release numbers", argv: ["node", "dist/tools/docs/docs-public.js", version] },
    { name: "site", argv: ["curl", "-fsS", "-o", "/dev/null", "https://velella.sh/ebb/"] },
    { name: "static api", argv: ["curl", "-fsS", "-o", "/dev/null", "https://velella.sh/ebb/api/v1/"] },
    { name: "npm audit signatures", argv: ["npm", "audit", "signatures"], cwd: clean },
    {
      name: "download release asset",
      argv: ["gh", "release", "download", tag, "--repo", repository, "--pattern", `${tarball}*`, "--dir", github],
    },
    {
      name: "compare npm and GitHub bytes",
      argv: ["cmp", join(clean, tarball), join(github, tarball)],
    },
    {
      name: "gh attestation verify",
      argv: [
        "gh",
        "attestation",
        "verify",
        join(github, tarball),
        "--bundle",
        join(github, `${tarball}.sigstore.json`),
        "--repo",
        repository,
        "--signer-workflow",
        `${repository}/.github/workflows/release.yml`,
        "--source-ref",
        `refs/tags/${tag}`,
      ],
    },
    { name: "scorecard", argv: ["node", "--experimental-strip-types", "tools/scorecard/watch.ts", "gate"] },
  ];
}

/** Every step runs to the end so the report lists all failures, but any failure makes the whole result a failure. */
export function verify(list: Step[], exec: Exec): { ok: boolean; results: StepResult[] } {
  const results = list.map((step) => {
    const outcome = exec(step);
    const ok = outcome.status === 0;
    return { name: step.name, ok, detail: ok ? "passed" : `exit ${outcome.status}: ${outcome.output.slice(-400)}` };
  });
  return { ok: results.length > 0 && results.every((r) => r.ok), results };
}

const exec: Exec = (step) => {
  const [command, ...args] = step.argv;
  const result = spawnSync(command ?? "", args, { cwd: step.cwd, encoding: "utf8" });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
};

function main(args: string[]): void {
  const [version, out] = args;
  if (!version || !out) throw new Error("Usage: verify-published.ts <version> <results.json>");
  const repository = process.env["GITHUB_REPOSITORY"] ?? "velella-sh/ebb";
  const clean = mkdtempSync(join(tmpdir(), "ebb-verify-"));
  spawnSync("npm", ["init", "-y"], { cwd: clean, stdio: "ignore" });
  const outcome = verify(steps(version, repository, `v${version}`, clean), exec);
<<<<<<< HEAD
  if (["0.2.6", "0.2.7", "0.2.8", "0.2.9", "0.2.10", "0.2.11"].includes(version) && outcome.ok) {
=======
  if (["0.2.6", "0.2.7", "0.2.8", "0.2.9", "0.2.10", "0.3.0"].includes(version) && outcome.ok) {
>>>>>>> 83d770716 (Resolve lifecycle evidence and allow 0.3.0 release transition (#2610))
    const acceptance = JSON.parse(readFileSync(join(clean, "acceptance.json"), "utf8"));
    Object.assign(outcome, { acceptance });
  }
  writeFileSync(out, `${JSON.stringify(outcome, null, 2)}\n`);
  for (const r of outcome.results.filter((x) => !x.ok)) console.error(`${r.name}: ${r.detail}`);
  if (!outcome.ok) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main(process.argv.slice(2));
