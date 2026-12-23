import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { capture, check, run, succeeds } from "../process/exec.ts";

const [raw, day, workflowRef, staged] = process.argv.slice(2);
const {
  GITHUB_REPOSITORY: repository,
  GITHUB_REF: ref = "",
  GITHUB_REF_NAME: refName,
  GITHUB_SHA: sha,
  GITHUB_SERVER_URL: server,
  GITHUB_RUN_ID: runId,
} = process.env;
check(
  raw && day && workflowRef && staged,
  "Supply the raw output, scan day, workflow ref and attested payload directory.",
);
check(/^\d{4}-\d{2}-\d{2}$/u.test(day), "Invalid scan day.");
check(repository === "velella-sh/ebb" && ref.startsWith("refs/heads/"), "Run from a branch of velella-sh/ebb.");
check(workflowRef === `${repository}/.github/workflows/repo-scan.yml@${ref}`, "Unexpected workflow ref.");

const tag = `repo-scan-${day}`;
const identity = [
  "--certificate-oidc-issuer",
  "https://token.actions.githubusercontent.com",
  "--certificate-identity",
  `https://github.com/${workflowRef}`,
];
// Use the same staged bytes the workflow attested before publication.
const names = readdirSync(staged).filter((name) => !name.startsWith("."));
const artifacts = [".json", ".jsonl"]
  .flatMap((extension) => names.filter((name) => name.endsWith(extension)).sort())
  .filter((name) => !name.startsWith("release-provenance."));
artifacts.push("SHA256SUMS");

if (succeeds("gh", ["release", "view", tag])) {
  // A retry checks the existing signed snapshot before using its release URL.
  const published = mkdtempSync(join(tmpdir(), "ebb-repo-scan-published-"));
  try {
    run("gh", ["release", "download", tag, "--dir", published]);
    check(
      readFileSync(resolve(staged, "SHA256SUMS")).equals(readFileSync(join(published, "SHA256SUMS"))),
      "The published checksums differ.",
    );
    const cwd = published;
    run("shasum", ["-a", "256", "-c", "SHA256SUMS"], { cwd });
    for (const file of artifacts) {
      run(
        "gh",
        [
          "attestation",
          "verify",
          file,
          "--bundle",
          "release-provenance.sigstore.json",
          "--repo",
          repository,
          "--signer-workflow",
          workflowRef.split("@")[0]!,
          "--source-ref",
          ref,
          "--source-digest",
          sha!,
        ],
        { cwd },
      );
    }
    for (const file of artifacts)
      run("cosign", ["verify-blob", "--bundle", `${file}.sigstore.json`, ...identity, file], { cwd });
  } finally {
    rmSync(published, { recursive: true, force: true });
  }
} else {
  const cwd = staged;
  run("sha256sum", ["--check", "--strict", "SHA256SUMS"], { cwd });
  const assets = ["release-provenance.sigstore.json", "release-provenance.intoto.jsonl"];
  for (const file of artifacts) {
    run("cosign", ["sign-blob", "--yes", "--bundle", `${file}.sigstore.json`, file], { cwd });
    run("cosign", ["verify-blob", "--bundle", `${file}.sigstore.json`, ...identity, file], { cwd });
    assets.push(file, `${file}.sigstore.json`);
  }
  run(
    "gh",
    [
      "release",
      "create",
      tag,
      ...assets,
      "--repo",
      repository,
      "--target",
      sha!,
      "--latest=false",
      "--title",
      `Repository lifecycle scan ${day}`,
      "--notes",
      "Signed raw scan data, pinned inputs and sample review evidence.",
    ],
    { cwd },
  );
}

copyFileSync(join(raw, "repo-scan-report.md"), "docs/repo-scan-report.md");
const navigation = "docs/_data/navigation.yml";
const text = readFileSync(navigation, "utf8");
if (!text.includes("url: /repo-scan-report/")) {
  const anchor = "        url: /accuracy/\n";
  check(text.split(anchor).length === 2, "Expected one Lifecycle date benchmark link in navigation");
  writeFileSync(
    navigation,
    text.replace(anchor, `${anchor}      - title: Repository lifecycle scan\n        url: /repo-scan-report/\n`),
  );
}

run("git", ["add", "docs/repo-scan-report.md", navigation]);
const branch = refName === "main" ? `automation/${tag}` : refName!;
if (!succeeds("git", ["diff", "--cached", "--quiet"])) {
  run("git", [
    "-c",
    "user.name=github-actions[bot]",
    "-c",
    "user.email=41898282+github-actions[bot]@users.noreply.github.com",
    "commit",
    "-m",
    `docs: publish the ${day} repository lifecycle scan`,
  ]);
  run("gh", ["auth", "setup-git"]);
  run("git", ["push", "origin", `HEAD:refs/heads/${branch}`]);
} else if (refName === "main") {
  process.exit(0);
}
const list: { number: number; isCrossRepository: boolean }[] = JSON.parse(
  capture("gh", [
    "pr",
    "list",
    "--head",
    branch,
    "--base",
    "main",
    "--state",
    "all",
    "--json",
    "number,isCrossRepository",
  ]),
);
if (!list.some((pr) => !pr.isCrossRepository)) {
  const body = join(raw, "report-pr.md");
  writeFileSync(
    body,
    `Publish the report generated and verified in [this run](${server}/${repository}/actions/runs/${runId}). The raw assets are available in the [signed release](${server}/${repository}/releases/tag/${tag}).\n`,
  );
  run("gh", [
    "pr",
    "create",
    "--head",
    branch,
    "--base",
    "main",
    "--title",
    `Publish the ${day} repository lifecycle scan`,
    "--body-file",
    body,
  ]);
}
