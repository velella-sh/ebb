import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { test, type TestContext } from "node:test";
import { parse } from "yaml";

import { DATA_SIGNER } from "../src/data-bundle.js";
import { appendReleaseLog } from "../src/data-release-log.js";

interface Step {
  with?: Record<string, string>;
  id?: string;
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  env?: Record<string, string>;
}
interface Workflow {
  on: {
    schedule?: Array<{ cron: string }>;
    workflow_call?: unknown;
    push?: { tags?: string[] };
    workflow_dispatch?: {
      inputs?: Record<string, { default?: boolean; type?: string }>;
    };
  };
  permissions?: Record<string, string>;
  jobs: Record<
    string,
    {
      "runs-on"?: string;
      if?: string;
      needs?: string;
      uses?: string;
      permissions?: Record<string, string>;
      env?: Record<string, string>;
      outputs?: Record<string, string>;
      with?: Record<string, string>;
      steps: Step[];
    }
  >;
}

const path = ".github/workflows/data-release.yml";
const workflow = parse(await readFile(resolve(path), "utf8")) as Workflow;
const schedule = parse(await readFile(".github/workflows/schedule.yml", "utf8")) as Workflow;
const mirrorWorkflow = parse(await readFile(".github/workflows/dataset-publish.yml", "utf8")) as Workflow;
const job = workflow.jobs.release!;
const commands = job.steps.map((step) => step.run ?? "").join("\n");

test("it releases on data tags and weekly schedule, and a manual run is a dry run by default", () => {
  assert.deepEqual(workflow.on.push?.tags, ["data-v*"]);
  assert.equal(workflow.on.workflow_dispatch?.inputs?.dry_run?.default, true);
  assert.equal(workflow.on.workflow_dispatch?.inputs?.dry_run?.type, "boolean");
  // data-release-4: weekly schedule
  assert.equal(workflow.on.workflow_dispatch?.inputs?.source_run?.type, "string");
  assert.deepEqual(workflow.on.schedule, [{ cron: "41 22 * * *" }]);
  assert.ok(schedule.on.schedule?.some(({ cron }) => cron === "17 5 * * 1"));
  const dispatch = schedule.jobs["data-release"]!;
  assert.deepEqual(dispatch.permissions, { actions: "write" });
  assert.match(dispatch.steps[0]!.run!, /data-release\.yml\/dispatches/);
  assert.match(dispatch.steps[0]!.run!, /ref=main/);
  assert.ok(dispatch.steps[0]!.run!.includes("inputs[merged_commits]=$MERGED_COMMITS"));
  assert.match(dispatch.steps[0]!.run!, /--name weekly-release/);
  assert.equal(dispatch.outputs?.published_tag, "${{ steps.dispatch.outputs.published_tag }}");
  assert.equal(dispatch.outputs?.checkout, "${{ steps.dispatch.outputs.checkout }}");
  assert.ok(dispatch.steps[0]!.run!.includes("inputs[source_run]=$GITHUB_RUN_ID"));
  assert.equal(job.steps[0]?.with?.ref, "${{ github.sha }}");
  const order = [
    "sources",
    "wait-for-sources",
    "reverify",
    "wait-for-reverify",
    "review-trail",
    "wait-for-review-trail",
    "vendor-drift",
    "wait-for-refresh",
    "importers",
    "wait-for-importers",
    "data-release",
  ];
  for (const [index, name] of order.entries()) {
    assert.ok(schedule.jobs[name], `${name} is part of the weekly schedule`);
    assert.equal(schedule.jobs[name].needs, order[index - 1]);
  }
  const version = job.steps.find(({ id }) => id === "version");
  assert.equal(version?.if, "steps.check_needed.outputs.needed == 'changed'");
  assert.equal(version?.env?.DRY_RUN, "${{ inputs.dry_run }}");
});

test("the release job can read source artifacts and attest published payloads", () => {
  assert.deepEqual(workflow.permissions, { contents: "read" });
  assert.deepEqual(job.permissions, {
    actions: "read",
    attestations: "write",
    contents: "write",
    "id-token": "write",
    issues: "write",
    "pull-requests": "write",
  });
});

test("third-party actions are pinned to exact versions", () => {
  for (const item of [...Object.values(workflow.jobs), ...Object.values(mirrorWorkflow.jobs)]) {
    for (const step of (item.steps ?? []).filter((s) => s.uses)) {
      // `./` and `$/` resolve inside this repository, so neither carries a pinned ref.
      if (step.uses!.startsWith("$/") || step.uses!.startsWith("./")) continue;
      assert.match(step.uses!, /^[\w./-]+@[0-9a-f]{40}$/, step.uses);
    }
  }
  assert.ok(job.steps.some((step) => step.uses?.startsWith("sigstore/cosign-installer@")));
});

test("the bundle is built twice, compared, and dated by the commit, not the clock", () => {
  assert.match(commands, /for run in a b/);
  assert.match(commands, /cmp out\/a\.json out\/b\.json/);
  assert.match(commands, /git log -1 --format=%cd --date=format-local/);
  assert.doesNotMatch(commands, /\bdate\b\s+-u|\$\(date/);
  assert.match(commands, /does not match the bundle version/);
  assert.match(commands, /npm run check|npm ci/);
});

test("the bundle is signed keylessly and verified against the signer identity before anything is published", () => {
  const signIndex = job.steps.findIndex((step) => step.run?.includes("cosign sign-blob"));
  const verifyIndex = job.steps.findIndex((step) => step.name === "Verify what was just signed");
  const publishIndex = job.steps.findIndex((step) => step.run?.includes("gh release create"));
  assert.ok(signIndex >= 0 && verifyIndex > signIndex && publishIndex > verifyIndex, "sign, then verify, then publish");
  assert.match(job.steps[signIndex]!.run!, /--yes --bundle "\$\{BUNDLE\}\.sigstore\.json"/);
  assert.doesNotMatch(commands, /--key\b|COSIGN_PRIVATE_KEY|COSIGN_PASSWORD/, "no long-lived keys");
  const verify = job.steps[verifyIndex]!.run!;
  assert.match(verify, /--certificate-oidc-issuer "\$\{OIDC_ISSUER\}"/);
  assert.match(verify, /--certificate-identity-regexp "\$\{IDENTITY_PATTERN\}"/);
});

test("production publication requires the pinned released reader to install and verify the signed candidate", () => {
  const artifact = job.steps.findIndex(({ name }) => name === "Keep the files as an artifact");
  const preflight = job.steps.findIndex(
    ({ name }) => name === "Check that the published reader can install the signed release",
  );
  const tag = job.steps.findIndex(({ name }) => name === "Create the tag for a branch release");
  const publish = job.steps.findIndex(({ id }) => id === "publish");
  assert.ok(artifact >= 0 && artifact < preflight && preflight < tag && tag < publish);
  const step = job.steps[preflight]!;
  assert.equal(step.if, "steps.version.outputs.publish == 'true'");
  assert.equal(step.env?.EBB_OFFLINE, "1");
  assert.match(step.run!, /npm ci --prefix tools\/ci-pins --ignore-scripts/u);
  assert.match(step.run!, /EBB_DATA_DIR=.*mktemp -d/u);
  assert.match(step.run!, /ebb=tools\/ci-pins\/node_modules\/\.bin\/ebb/u);
  assert.match(step.run!, /"\$ebb" update --offline --from "\$BUNDLE" --data-version "\$VERSION"/u);
  assert.match(step.run!, /"\$ebb" verify "\$EBB_DATA_DIR\/data\/\$VERSION\/bundle\.json"/u);
});

test("the workflow and the verifier agree on who may sign", () => {
  assert.equal(job.env?.IDENTITY_PATTERN, DATA_SIGNER.identityPattern);
  assert.equal(job.env?.OIDC_ISSUER, DATA_SIGNER.issuer);
  const identity = new RegExp(DATA_SIGNER.identityPattern);
  const prefix = "https://github.com/velella-sh/ebb/.github/workflows/data-release.yml";
  for (const accepted of [
    `${prefix}@refs/tags/data-v2026.10.16`,
    `${prefix}@refs/tags/data-v2026.10.16.2`,
    `${prefix}@refs/heads/main`,
  ])
    assert.ok(identity.test(accepted), accepted);
  for (const rejected of [
    "https://github.com/velella-sh/ebb/.github/workflows/ci.yml@refs/heads/main",
    "https://github.com/someone/ebb/.github/workflows/data-release.yml@refs/heads/main",
    "https://github.com/someone/ebb-fork/.github/workflows/data-release.yml@refs/heads/main",
    `${prefix}@refs/heads/feature`,
    `${prefix}@refs/tags/v1.0.0`,
    `${prefix}@refs/tags/data-v2026.10.16-evil`,
    `${prefix}@refs/pull/12/merge`,
    `x${prefix}@refs/heads/main`,
  ])
    assert.equal(identity.test(rejected), false, rejected);
  assert.ok(path.endsWith("data-release.yml"));
});

test("it publishes the bundle, its signature, and checksums", () => {
  assert.match(commands, /sha256sum -- .*rules\.csv rules\.jsonl counts-by-\*\.csv/s);
  assert.match(commands, /sha256sum --check --strict SHA256SUMS/);
  assert.match(
    commands,
    /cosign sign-blob --yes --bundle out\/DATASET-SHA256SUMS\.sigstore\.json out\/DATASET-SHA256SUMS/,
  );
  assert.match(commands, /gh release create .* out\/\*/s);
  assert.match(commands, /--latest=false/, "a data bundle must never become the repository's Latest release");
  assert.match(commands, /--verify-tag/);
});

test("data release builds and checks the snapshot before publication and calls the mirror only after publication", () => {
  const snapshot = job.steps.findIndex((step) => step.name === "Build and replay the research snapshot");
  const sign = job.steps.findIndex((step) => step.name === "Sign dataset checksums");
  const publish = job.steps.findIndex((step) => step.name === "Publish the release");
  assert.ok(snapshot >= 0 && snapshot < sign && sign < publish);
  assert.match(job.steps[snapshot]!.run!, /rebuild --rules out\/rules\.jsonl/);
  assert.match(job.steps[snapshot]!.run!, /cmp "\$table"/);
  const publishGate = "steps.version.outputs.publish == 'true'";
  assert.equal(job.steps[sign]!.if, publishGate);
  assert.equal(job.steps[publish]!.if, publishGate);
  const createTag = job.steps.find(({ name }) => name === "Create the tag for a branch release");
  assert.equal(createTag?.if, `${publishGate} && github.ref_type == 'branch'`);
  assert.equal(job.outputs?.version, "${{ steps.bundle.outputs.version }}");
  assert.match(job.steps.find(({ id }) => id === "bundle")?.run ?? "", /echo "version=\$\{VERSION\}"/);
  assert.match(workflow.jobs.dataset?.if ?? "", /published == 'true' && vars\.EBB_HF_DATASET != ''/);
  assert.equal(workflow.jobs.dataset?.uses, "./.github/workflows/dataset-publish.yml");
  assert.equal(workflow.jobs.dataset?.with?.version, "${{ needs.release.outputs.version }}");
  assert.match(mirrorWorkflow.jobs.publish?.if ?? "", /github\.event_name == 'workflow_dispatch'.*refs\/heads\/main/);
});

test("the mirror only accepts files in the signed snapshot inventory", {
  skip:
    process.platform === "win32" ||
    spawnSync("sha256sum", ["--version"]).status !== 0 ||
    spawnSync("jq", ["--version"]).status !== 0,
}, async (t) => {
  const cwd = await stepDirectory(t);
  const step = mirrorWorkflow.jobs.publish!.steps.find(({ name }) => name === "Verify the published release assets")!;
  const script = `gh() {
    case "$2" in
      view) echo true ;;
      download)
        mkdir "$RUNNER_TEMP/dataset"
        (
          cd "$RUNNER_TEMP/dataset"
          printf '{"dataVersion":"%s"}\\n' "$VERSION" > dataset-manifest.json
          printf 'rule rows\\n' > rules.jsonl
          sha256sum dataset-manifest.json rules.jsonl > DATASET-SHA256SUMS
          touch DATASET-SHA256SUMS.sigstore.json
          if [ "$SCENARIO" = 'extra-file' ]; then touch counts-by-extra.csv; fi
        ) ;;
      *) return 1 ;;
    esac
  }
  cosign() { [ "$1" = verify-blob ]; }
  ${step.run}`;
  for (const [scenario, expected] of [
    ["normal", 0],
    ["extra-file", 1],
  ] as const) {
    await rm(join(cwd, "dataset"), { recursive: true, force: true });
    const result = runStep(cwd, script, { RUNNER_TEMP: cwd, SCENARIO: scenario, VERSION: "2026.12.03" });
    assert.equal(result.status, expected, `${scenario}: ${result.stderr}`);
    if (expected !== 0) assert.match(result.stdout, /^\+counts-by-extra\.csv$/mu);
  }
});

test("the mirror card only advertises predictions when they are in the snapshot", {
  skip: process.platform === "win32" || spawnSync("sha256sum", ["--version"]).status !== 0,
}, async (t) => {
  const script = `
    mkdir "$RUNNER_TEMP/bin"
    cat > "$RUNNER_TEMP/bin/git" <<'FAKE'
#!/bin/bash
case "$*" in
  'clone --branch main --single-branch '*) mkdir "$RUNNER_TEMP/hf" ;;
  "-C $RUNNER_TEMP/hf add -- "*|"-C $RUNNER_TEMP/hf diff --cached --quiet") ;;
  "-C $RUNNER_TEMP/hf rev-parse HEAD") printf '%040d\\n' 1 ;;
  *) exit 1 ;;
esac
FAKE
    cat > "$RUNNER_TEMP/bin/curl" <<'FAKE'
#!/bin/bash
url="\${@: -3:1}"
cp "$RUNNER_TEMP/hf/\${url#*/resolve/*/}" "\${@: -1}"
FAKE
    chmod +x "$RUNNER_TEMP/bin/git" "$RUNNER_TEMP/bin/curl"
    export PATH="$RUNNER_TEMP/bin:$PATH"
    (
      mkdir "$RUNNER_TEMP/dataset"
      cd "$RUNNER_TEMP/dataset"
      printf '{}\\n' > rules.jsonl
      if [ "$SCENARIO" = 'with-predictions' ]; then printf '{}\\n' > predictions.jsonl; fi
      sha256sum ./*.jsonl > DATASET-SHA256SUMS
      touch DATASET-SHA256SUMS.sigstore.json
    )
    cd "$TEST_ROOT"
    node dist/tools/release/dataset-mirror.js
  `;
  for (const scenario of ["rules-only", "with-predictions"]) {
    const cwd = await stepDirectory(t);
    const result = runStep(cwd, script, {
      RUNNER_TEMP: cwd,
      SCENARIO: scenario,
      HF_DATASET: "test/ebb",
      HF_TOKEN: "test-token",
      VERSION: "2026.12.04",
    });
    assert.equal(result.status, 0, `${scenario}: ${result.stderr}`);
    const card = await readFile(join(cwd, "hf", "README.md"), "utf8");
    const { configs } = parse(card.split("---")[1]!) as { configs: { data_files: { path: string }[] }[] };
    const files = configs.flatMap(({ data_files }) => data_files.map(({ path }) => path));
    assert.deepEqual(
      files,
      scenario === "rules-only"
        ? ["snapshots/2026.12.04/rules.jsonl"]
        : ["snapshots/2026.12.04/rules.jsonl", "snapshots/2026.12.04/predictions.jsonl"],
    );
    for (const file of files) assert.equal(await readFile(join(cwd, "hf", file), "utf8"), "{}\n");
  }
});

test("the release log is extended from the previous release, checked, signed, and published with the bundle", () => {
  assert.match(commands, /data-release-log\.js check previous-log\.jsonl/);
  assert.match(commands, /data-release-log\.js append previous-log\.jsonl/);
  assert.match(commands, /check out\/release-log\.jsonl --previous previous-log\.jsonl/);
  assert.match(
    commands,
    /cosign sign-blob --yes --bundle out\/release-log\.jsonl\.sigstore\.json out\/release-log\.jsonl/,
  );
  assert.match(
    commands,
    /sha256sum ebb-data-\*\.json release-log\.jsonl release-log\.jsonl\.sigstore\.json > SHA256SUMS/,
  );
});

test("release-log-4: the release body is the summary and the full notes are attached", () => {
  assert.match(commands, /data-release-notes\.js/);
  assert.match(commands, /--out out\/release-notes\.md/);
  assert.match(commands, /--json-diff out\/data-diff\.json/);
  assert.match(commands, /--summary out\/release-summary\.md/);
  assert.match(commands, /--details-url "\$GITHUB_SERVER_URL\/\$GITHUB_REPOSITORY\/releases\/download\/\$TAG"/);
  assert.match(commands, /gh release create .* out\/\*/s);
  assert.match(commands, /--notes-file out\/release-summary\.md/);
});

test("data-release-4 & 2: detects whether data changed and stops early when unchanged", () => {
  assert.match(commands, /data-release-needed\.js/);
  assert.match(commands, /needed=\$\{STATUS\}/);
});

test("data-release-5: gates release on npm run lint:rules and source report date-changed findings", () => {
  assert.match(commands, /npm run lint:rules/);
  assert.match(commands, /date-changed/);
  assert.match(commands, /GITHUB_STEP_SUMMARY/);
});

test("data-release-6: verifies published release on clean machine with ebb update and ebb verify", () => {
  const verifyJob = workflow.jobs.verify;
  assert.ok(verifyJob, "verify job exists");
  assert.equal(verifyJob["runs-on"], "ubuntu-latest");
  assert.match(verifyJob.if ?? "", /needs\.release\.outputs\.published == 'true'/);
  const verifyCommands = verifyJob.steps.map((s) => s.run ?? "").join("\n");
  assert.match(verifyCommands, /npm ci --prefix tools\/ci-pins --ignore-scripts/);
  assert.match(verifyCommands, /tools\/ci-pins\/node_modules\/\.bin\/ebb/);
  assert.match(verifyCommands, /ebb\(\) \{ node dist\/src\/bin\.js /);
  assert.match(verifyCommands, /ebb update --data-version "\$VERSION"/);
  assert.match(verifyCommands, /ebb verify "\$EBB_DATA_DIR\/data\/\$VERSION\/bundle\.json"/);
});

test("clean verification uses a capable npm CLI or builds the release CLI and verifies the exact version", {
  skip: process.platform === "win32",
}, async (t) => {
  const cwd = await stepDirectory(t);
  const step = workflow.jobs.verify!.steps.find(
    ({ name }) => name === "Verify release with ebb update and ebb verify",
  )!;
  const cli = join(cwd, "tools/ci-pins/node_modules/.bin/ebb");
  await mkdir(join(cwd, "tools/ci-pins/node_modules/.bin"), { recursive: true });
  await writeFile(
    cli,
    `#!/usr/bin/env bash
    if [ "$1" = '--help' ]; then
      [ "$SCENARIO" != 'modern' ] || printf '  ebb update [options]\n  ebb verify <file>\n'
    else
      printf 'published %s\n' "$*"
    fi`,
    { mode: 0o755 },
  );
  const script = `npm() { printf 'npm %s\n' "$*"; }
  node() { printf 'built %s\n' "$*"; }
  ${step.run}`;
  for (const [scenario, prefix] of [
    ["modern", "published"],
    ["legacy", "built dist/src/bin.js"],
  ] as const) {
    const result = runStep(cwd, script, {
      GITHUB_WORKSPACE: cwd,
      RUNNER_TEMP: cwd,
      SCENARIO: scenario,
      VERSION: "2026.12.03",
    });
    assert.ok(result.stdout.includes("npm ci --prefix tools/ci-pins --ignore-scripts\n"));
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes(`${prefix} update --data-version 2026.12.03\n`));
    assert.ok(result.stdout.includes(`${prefix} verify ${cwd}/ebb-release-verification/data/2026.12.03/bundle.json\n`));
    assert.equal(result.stdout.includes("npm run build --silent"), scenario === "legacy");
  }
});

test("data-release-7: manages failure issue on scheduled runs and reuses existing open issue", () => {
  assert.match(commands, /<!-- data-release-failure -->/);
  assert.match(commands, /gh issue list/);
  assert.match(commands, /gh issue comment/);
  assert.match(commands, /gh issue create/);
  assert.match(commands, /gh issue close/);
});

test("data-release-8: prepares a patch pull request with fresh data after release", () => {
  assert.match(commands, /npm version patch --no-git-tag-version/);
  assert.match(commands, /npm version patch --no-git-tag-version\s+node dist\/tools\/release\/sync-patch-version\.js/);
  assert.match(commands, /sync-patch-version\.js\s+npm run refresh:cli-time-golden/);
  assert.match(commands, /gh pr create/);
  assert.match(commands, /--body-file out\/release-summary\.md/);
});

test("the data release only proposes a software bump from the public npm version", {
  skip: process.platform === "win32",
}, async (t) => {
  const cwd = await stepDirectory(t);
  const script = job.steps.find((step) => step.name === "Open pull request for package patch release")?.run;
  assert.ok(script);
  const stubs = `
    jq() { [ "$*" = "-er .version package.json" ] && printf '0.2.1\\n'; }
    npm() {
      if [ "$*" = "view @velella/ebb version --registry https://registry.npmjs.org" ]; then
        [ -n "$PUBLIC_VERSION" ] && printf '%s\\n' "$PUBLIC_VERSION"
      else
        printf 'npm %s\\n' "$*"
      fi
    }
    git() { printf 'git %s\\n' "$*"; }
    node() { printf 'node %s\\n' "$*"; }
    gh() {
      printf 'gh %s\\n' "$*"
      [ "$1 $2" != "pr view" ]
    }
  `;
  for (const publicVersion of ["0.2.0", "0.2.1", ""]) {
    const result = runStep(cwd, stubs + script, { PUBLIC_VERSION: publicVersion, VERSION: "2026.12.04" });
    assert.equal(result.status, 0, result.stderr);
    if (publicVersion === "0.2.1") {
      assert.match(result.stdout, /--cutoff-module src\/mcp\/resources\/cutoff-data\.ts/u);
      assert.match(result.stdout, /git add .*src\/mcp\/resources\/cutoff-data\.ts/u);
      assert.match(result.stdout, /npm version patch --no-git-tag-version/);
      assert.match(result.stdout, /gh pr create --head chore\/data-2026\.12\.04/);
    } else {
      assert.match(result.stdout, /[Ss]kipped/);
      assert.doesNotMatch(result.stdout, /^(?:git|gh|npm version) /m);
    }
  }
});

test("the patch version is copied to the runtime and both registry manifests", {
  skip: process.platform === "win32",
}, async (t) => {
  const cwd = await stepDirectory(t);
  await mkdir(join(cwd, "src"));
  await writeFile(join(cwd, "package.json"), JSON.stringify({ name: "@velella/ebb", version: "0.2.2" }));
  await writeFile(join(cwd, "jsr.json"), JSON.stringify({ name: "@velella/ebb", version: "0.2.1" }));
  const other = { registryType: "npm", identifier: "other-package", version: "1.0.0" };
  const serverPackage = { registryType: "npm", identifier: "@velella/ebb", version: "0.2.1" };
  await writeFile(join(cwd, "server.json"), JSON.stringify({ version: "0.2.1", packages: [other, serverPackage] }));
  await writeFile(join(cwd, "src/version.ts"), 'export const VERSION = "0.2.1";\n');
  const result = runStep(cwd, "node dist/tools/release/sync-patch-version.js");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(await readFile(join(cwd, "src/version.ts"), "utf8"), 'export const VERSION = "0.2.2";\n');
  const readJson = async (name: string) => JSON.parse(await readFile(join(cwd, name), "utf8"));
  assert.deepEqual(await readJson("jsr.json"), { name: "@velella/ebb", version: "0.2.2" });
  assert.deepEqual(await readJson("server.json"), {
    version: "0.2.2",
    packages: [other, { ...serverPackage, version: "0.2.2" }],
  });
});

async function stepDirectory(t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "ebb-release-step-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function runStep(dir: string, commands: string, env: Record<string, string> = {}) {
  const useBuiltTools = 'node() { local entry="$1"; shift; command node "$TEST_ROOT/$entry" "$@"; }\n';
  return spawnSync("bash", ["-e", "-c", useBuiltTools + commands], {
    cwd: dir,
    encoding: "utf8",
    env: {
      PATH: dirname(process.execPath) + delimiter + (process.env.PATH ?? ""),
      TEST_ROOT: resolve("."),
      TMPDIR: dir,
      GITHUB_OUTPUT: join(dir, "output.txt"),
      GITHUB_STEP_SUMMARY: join(dir, "summary.txt"),
      ...env,
    },
  });
}

const branchGuard = job.steps.find(({ name }) => name === "Verify the branch for scheduled and manual runs")!;
const versionStep = job.steps.find(({ name }) => name === "Work out the version")!.run!;
const sourceStep = job.steps.find(({ name }) => name === "Quality gate - source report date-changed")!.run!;

test("manual and scheduled releases reject every ref outside main", {
  skip: process.platform === "win32",
}, async (t) => {
  const cwd = await stepDirectory(t);
  assert.equal(branchGuard.if, "github.event_name != 'push'");
  assert.equal(runStep(cwd, branchGuard.run!, { GITHUB_REF: "refs/heads/main" }).status, 0);
  for (const ref of ["refs/heads/topic", "refs/tags/data-v2026.11.21", "refs/pull/12/merge"]) {
    const result = runStep(cwd, branchGuard.run!, { GITHUB_REF: ref });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /require the main branch/);
  }
});

function logEntry(version: string): Parameters<typeof appendReleaseLog>[1] {
  return {
    version,
    contentDigest: "sha256:" + "a".repeat(64),
    bundleSha256: "sha256:" + "b".repeat(64),
    createdAt: version.split(".").slice(0, 3).join("-") + "T07:00:00Z",
  };
}

test("the release needs the signed log of the latest stable data release", {
  skip: process.platform === "win32",
}, async (t) => {
  const cwd = await stepDirectory(t);
  const step = job.steps.find(({ id }) => id === "check_needed")!;
  const cosign = job.steps.findIndex(({ uses }) => uses?.startsWith("sigstore/cosign-installer@"));
  assert.ok(cosign >= 0 && cosign < job.steps.indexOf(step));
  const script = `gh() {
    case "$1 $2" in
      'release list')
        [ "$3 $4" = '--exclude-drafts --exclude-pre-releases' ] || return 1
        case "$SCENARIO" in
          lookup-failure) return 1 ;;
          bootstrap) echo '[]' ;;
          *) echo '[{"tagName":"data-v2026.11.11"},{"tagName":"v0.2.0"},{"tagName":"data-v2026.11.12"}]' ;;
        esac ;;
      'release download')
        [ "$3" = 'data-v2026.11.11' ] || return 1
        [ "$SCENARIO" != 'download-failure' ] || return 1
        [ "$*" = 'release download data-v2026.11.11 --dir previous-release --pattern release-log.jsonl --pattern release-log.jsonl.sigstore.json' ] || return 1
        mkdir -p previous-release
        cp fixture-log.jsonl previous-release/release-log.jsonl
        touch previous-release/release-log.jsonl.sigstore.json ;;
      *) return 1 ;;
    esac
  }
  cosign() {
    [ "$*" = 'verify-blob --bundle previous-release/release-log.jsonl.sigstore.json --certificate-oidc-issuer issuer --certificate-identity-regexp expected-signer previous-release/release-log.jsonl' ] || return 1
    [ "$SCENARIO" != 'invalid-signature' ] || return 1
    touch log-verified
  }
  git() {
    [ -f log-verified ] || return 1
    case "$*" in
      'fetch --no-tags origin refs/tags/data-v2026.11.11')
        [ "$SCENARIO" != 'missing-release-tag' ] ;;
      'ls-tree FETCH_HEAD -- registry/declared.json')
        if [ "$SCENARIO" = 'prior-index' ]; then echo registry/declared.json; fi ;;
      'show FETCH_HEAD:registry/declared.json')
        cat fixture-index.json ;;
      *) return 1 ;;
    esac
  }
  node() {
    if [ "$SCENARIO" = 'bootstrap' ]; then
      [ "$*" = 'dist/tools/release/data-release-needed.js previous-log.jsonl' ] || return 1
      [ -f previous-log.jsonl ] && [ ! -s previous-log.jsonl ] || return 1
    else
      [ "$*" = 'dist/tools/release/data-release-needed.js previous-log.jsonl --previous-declaration-index previous-declared.json' ] || return 1
      [ -f log-verified ] && cmp fixture-log.jsonl previous-log.jsonl || return 1
      if [ "$SCENARIO" = 'prior-index' ]; then
        cmp fixture-index.json previous-declared.json || return 1
      else
        jq -e '.schemaVersion == "ebb.declared.v1" and .entries == []' previous-declared.json >/dev/null || return 1
      fi
    fi
    echo changed
  }
  ${step.run}`;
  for (const [scenario, eligible, version] of [
    ["bootstrap", true, "2026.11.11"],
    ["valid", true, "2026.11.11"],
    ["prior-index", true, "2026.11.11"],
    ["lookup-failure", false, "2026.11.11"],
    ["download-failure", false, "2026.11.11"],
    ["invalid-signature", false, "2026.11.11"],
    ["wrong-version", false, "2026.11.10"],
    ["missing-release-tag", false, "2026.11.11"],
  ] as const) {
    await rm(join(cwd, "log-verified"), { force: true });
    await rm(join(cwd, "previous-log.jsonl"), { force: true });
    await writeFile(join(cwd, "fixture-log.jsonl"), appendReleaseLog("", logEntry(version)));
    await writeFile(join(cwd, "fixture-index.json"), '{"schemaVersion":"ebb.declared.v1","entries":[]}\n');
    await writeFile(join(cwd, "output.txt"), "");
    const result = runStep(cwd, script, {
      GITHUB_EVENT_NAME: "workflow_dispatch",
      CYCLE_SOURCE_RUN: "45211235089",
      GITHUB_REF_NAME: "data-v2026.11.12",
      OIDC_ISSUER: "issuer",
      IDENTITY_PATTERN: "expected-signer",
      SCENARIO: scenario,
    });
    const output = await readFile(join(cwd, "output.txt"), "utf8");
    assert.equal(result.status, eligible ? 0 : 1, `${scenario}: ${result.stderr}`);
    assert.equal(output.includes("needed=changed"), eligible, scenario);
    if (!eligible && scenario !== "missing-release-tag") {
      await assert.rejects(readFile(join(cwd, "previous-log.jsonl"), "utf8"), { code: "ENOENT" });
    }
  }
});

test("the daily schedule publishes changed data and skips unchanged data", {
  skip: process.platform === "win32",
}, async (t) => {
  const cwd = await stepDirectory(t);
  const check = job.steps.find(({ id }) => id === "check_needed")!;
  for (const [event, sourceRun, needed] of [
    ["schedule", "", "unchanged"],
    ["workflow_dispatch", "45211235089", "unchanged"],
    ["workflow_dispatch", "", "changed"],
    ["push", "", "changed"],
  ] as const) {
    await writeFile(join(cwd, "output.txt"), "");
    const result = runStep(cwd, `gh() { :; }\nnode() { echo unchanged; }\n${check.run}`, {
      GITHUB_EVENT_NAME: event,
      CYCLE_SOURCE_RUN: sourceRun,
      GITHUB_REF_NAME: "main",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(await readFile(join(cwd, "output.txt"), "utf8"), new RegExp(`^needed=${needed}$`, "mu"), event);
  }
  await writeFile(join(cwd, "previous-log.jsonl"), appendReleaseLog("", logEntry("2026.11.11")));
  await writeFile(join(cwd, "output.txt"), "");
  const result = runStep(cwd, `git() { printf '%s\\n' '2026-11-21T07:03:01Z'; }\n${versionStep}`, {
    GITHUB_EVENT_NAME: "schedule",
    GITHUB_REF_TYPE: "branch",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(await readFile(join(cwd, "output.txt"), "utf8"), /tag=data-v2026\.11\.21\npublish=true\n/u);
});

test("run 45668959310's first release that day produces valid GitHub outputs", {
  skip: process.platform === "win32",
}, async (t) => {
  const cwd = await stepDirectory(t);
  await writeFile(join(cwd, "previous-log.jsonl"), appendReleaseLog("", logEntry("2026.11.11")));
  const result = runStep(cwd, `git() { printf '%s\\n' '2026-11-21T07:03:01Z'; }\n${versionStep}`, {
    GITHUB_EVENT_NAME: "workflow_dispatch",
    CYCLE_SOURCE_RUN: "45211235089",
    DRY_RUN: "false",
    GITHUB_REF_TYPE: "branch",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.equal(
    await readFile(join(cwd, "output.txt"), "utf8"),
    "created_at=2026-11-21T07:03:01Z\nrevision=\nsequence=2\ntag=data-v2026.11.21\npublish=true\n",
  );
});

test("same-day scheduled and manual releases use the highest verified revision; dry runs and explicit tags keep their version path", {
  skip: process.platform === "win32",
}, async (t) => {
  const cwd = await stepDirectory(t);
  const log = ["2026.11.11", "2026.11.21", "2026.11.21.2", "2026.11.21.10"].reduce(
    (text, version) => appendReleaseLog(text, logEntry(version)),
    "",
  );
  const script = `git() { printf '%s\\n' '2026-11-21T07:03:01Z'; }\n${versionStep}`;
  const logPath = join(cwd, "previous-log.jsonl");
  await writeFile(logPath, log);
  for (const [env, suffix] of [
    [
      {
        GITHUB_EVENT_NAME: "workflow_dispatch",
        GITHUB_REF_TYPE: "branch",
        DRY_RUN: "false",
        CYCLE_SOURCE_RUN: "45211235089",
      },
      "revision=11\nsequence=5\ntag=data-v2026.11.21.11\npublish=true\n",
    ],
    [
      { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF_TYPE: "branch", DRY_RUN: "false" },
      "revision=11\nsequence=5\ntag=data-v2026.11.21.11\npublish=true\n",
    ],
    [
      { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF_TYPE: "branch", DRY_RUN: "true" },
      "revision=\nsequence=5\ntag=data-dry-run\npublish=false\n",
    ],
    [
      { GITHUB_EVENT_NAME: "push", GITHUB_REF_TYPE: "tag", GITHUB_REF_NAME: "data-v2026.11.21.12" },
      "revision=12\nsequence=5\ntag=data-v2026.11.21.12\npublish=true\n",
    ],
  ] as const) {
    await writeFile(join(cwd, "output.txt"), "");
    const result = runStep(cwd, script, env);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(await readFile(join(cwd, "output.txt"), "utf8"), "created_at=2026-11-21T07:03:01Z\n" + suffix);
  }
  await writeFile(logPath, log.trimEnd());
  await writeFile(join(cwd, "output.txt"), "");
  const broken = runStep(cwd, script, {
    GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_REF_TYPE: "branch",
    DRY_RUN: "false",
    CYCLE_SOURCE_RUN: "45211235089",
  });
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /log must end with a newline/u);
  assert.equal(await readFile(join(cwd, "output.txt"), "utf8"), "");
});

test("the source gate selects one completed main run and rejects missing, invalid, and blocking reports", {
  skip: process.platform === "win32",
}, async (t) => {
  const cwd = await stepDirectory(t);
  const report = {
    schemaVersion: "ebb.source-check.v1",
    checkedAt: "2026-11-23T15:59:03.531Z",
    registries: 25,
    rules: 830,
    sources: 528,
    ok: 500,
    stale: [],
    duePromotion: [],
    unreachable: [],
    changed: [],
    blocked: [],
    unrecorded: [],
  };
  const script = `gh() {
    if [ "$*" = 'run list --workflow sources.yml --branch main --status completed --limit 20 --json databaseId --jq .[].databaseId' ]; then
      if [ "$SCENARIO" = 'no-runs' ]; then return; fi
      echo 45211235089
    elif [ "$*" = 'run list --workflow schedule.yml --branch main --status completed --limit 20 --json databaseId --jq .[].databaseId' ]; then
      if [ "$SCENARIO" = 'no-runs' ]; then return; fi
      echo 45211235090
    elif [[ "$2" == *'/actions/runs/45211235089' ]]; then
      if [ "$SCENARIO" = 'wrong-parent' ]; then echo "untrusted"; return; fi
      echo ".github/workflows/schedule.yml schedule main in_progress"
    elif [[ "$2" == *'/45211235090/artifacts?name=source-report' ]]; then
      return 0
    elif [[ "$2" == *'/45211235089/artifacts?name=source-report' ]]; then
      echo 123
    elif [ "$1 $2 $3 $4 $5 $6" = 'run download 45211235089 --name source-report --dir' ]; then
      if [ "$SCENARIO" = 'no-artifact' ]; then return 1; fi
      cp source-report.json "$7/source-report.json"
    else
      printf 'Unexpected GitHub CLI command: %s\\n' "$*" >&2
      return 1
    fi
  }
  ${sourceStep}`;
  const fixture = join(cwd, "source-report.json");
  await writeFile(fixture, JSON.stringify({ ...report, "date-changed": [] }));
  const clear = runStep(cwd, script);
  assert.equal(clear.status, 0, clear.stderr);
  assert.match(clear.stdout, /45211235089 reported no date-changed findings/u);
  const sameCycle = runStep(cwd, script, { CYCLE_SOURCE_RUN: "45211235089", SCENARIO: "no-runs" });
  assert.equal(sameCycle.status, 0, sameCycle.stderr);
  const wrongParent = runStep(cwd, script, { CYCLE_SOURCE_RUN: "45211235089", SCENARIO: "wrong-parent" });
  assert.equal(wrongParent.status, 1);
  assert.match(wrongParent.stderr, /Expected an active scheduled run/);

  for (const [scenario, content, expected] of [
    ["no-runs", JSON.stringify(report), /No completed source freshness run/u],
    ["no-artifact", JSON.stringify(report), /no downloadable source-report artifact/u],
    ["bad-json", "{}", /has no valid source report/u],
    ["malformed-json", "{", /has no valid source report/u],
    ["missing-check", JSON.stringify(report), /has no valid source report/u],
    ["invalid-results", JSON.stringify({ ...report, "date-changed": "0" }), /has no valid source report/u],
    [
      "positive-findings",
      JSON.stringify({
        ...report,
        "date-changed": [
          {
            url: "https://example.com/evidence",
            ruleIds: ["fixture.rule"],
            expected: "2027-01-01",
            actual: "2027-02-01",
          },
        ],
      }),
      /reported 1 date-changed findings/u,
    ],
  ] as const) {
    await writeFile(fixture, content);
    await writeFile(join(cwd, "summary.txt"), "");
    const result = runStep(cwd, script, { SCENARIO: scenario });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, expected);
    assert.match(await readFile(join(cwd, "summary.txt"), "utf8"), expected);
  }
});

test("data safety is a blocking quality gate before signing", { skip: process.platform === "win32" }, async (t) => {
  const name = "Quality gate - registry safety and public counts";
  const gate = job.steps.find((step) => step.name === name);
  assert.ok(gate?.run);
  assert.equal(gate.if, undefined);
  assert.ok(job.steps.indexOf(gate) < job.steps.findIndex((step) => step.name === "Sign the bundle (keyless)"));
  const cwd = await stepDirectory(t);
  const result = runStep(
    cwd,
    `
    node() {
      if [[ "$1" == dist/tools/safety/checks.js ]]; then return 1; fi
      touch afterwards
    }
    ${gate.run}
  `,
    { GITHUB_REPOSITORY: "velella-sh/ebb", PREVIOUS_TAG: "data-v2026.12.04" },
  );
  assert.equal(result.status, 1, result.stderr);
  await assert.rejects(readFile(join(cwd, "afterwards")));
});

test("large safety reports preserve the gate failure and a concise job summary", {
  skip: process.platform === "win32",
}, async (t) => {
  const gate = job.steps.find(({ name }) => name === "Quality gate - registry safety and public counts")!;
  const cwd = await stepDirectory(t);
  const result = runStep(
    cwd,
    `
    node() {
      printf '%1100000s\\n' 'details' > "$GITHUB_STEP_SUMMARY"
      echo 'Data safety checks: {"gates":false}' >> "$GITHUB_STEP_SUMMARY"
      return 2
    }
    ${gate.run}
  `,
    { RUNNER_TEMP: cwd },
  );
  assert.equal(result.status, 2, result.stderr);
  const summary = await readFile(join(cwd, "summary.txt"), "utf8");
  assert.match(summary, /data-safety artifact/);
  assert.match(summary, /"gates":false/);
  assert.ok(summary.length < 200);
  assert.ok((await readFile(join(cwd, "data-safety.md"), "utf8")).length > 1048576);
});

test("the release checkout must include every data merge", { skip: process.platform === "win32" }, async (t) => {
  const cwd = await stepDirectory(t);
  const script = job.steps.find(({ name }) => name === "Verify merged data in the release checkout")!.run!;
  assert.equal(
    schedule.jobs["data-release"]?.steps[0]?.env?.MERGED_COMMITS,
    "${{ needs.wait-for-importers.outputs.merged_commits }}",
  );
  const setup = runStep(
    cwd,
    `
    git init -q
    git config user.name test
    git config user.email test@example.com
    git commit -qm first --allow-empty
    git rev-parse HEAD
    git commit -qm second --allow-empty
    git rev-parse HEAD
  `,
  );
  assert.equal(setup.status, 0, setup.stderr);
  const commits = setup.stdout.trim().split("\n").join(" ");
  assert.equal(runStep(cwd, script, { MERGED_COMMITS: "" }).status, 0);
  assert.equal(runStep(cwd, script, { MERGED_COMMITS: commits }).status, 0);
  assert.notEqual(runStep(cwd, "git checkout -q HEAD^\n" + script, { MERGED_COMMITS: commits }).status, 0);
});

test("weekly evidence rejects missing or overlapping stages across job pages", {
  skip: spawnSync("jq", ["--version"]).status !== 0,
}, () => {
  const guard = schedule.jobs["release-check"]!.if!;
  assert.match(guard, /github.event_name == 'schedule'/);
  assert.match(guard, /github.event.schedule == '17 5 \* \* 1'/);
  assert.match(guard, /published_tag != ''/);
  const names = Object.keys(schedule.jobs).slice(0, Object.keys(schedule.jobs).indexOf("release-check"));
  const jobs = names.map((name, index) => ({
    name: name + " / nested",
    conclusion: "success",
    started_at: index,
    completed_at: index + 1,
    html_url: "https://example.org/" + name,
  }));
  const record = () =>
    spawnSync(process.execPath, ["--experimental-strip-types", "tools/workflows/weekly-cycle.ts"], {
      encoding: "utf8",
      input: JSON.stringify([{ jobs: jobs.slice(0, 5) }, { jobs: jobs.slice(5) }]),
      env: { ...process.env, MERGED_COMMITS: "abc def", TAG: "data-v2026.12.21", GITHUB_RUN_ID: "123" },
    });
  const result = record();
  assert.equal(result.status, 0, result.stderr);
  const evidence = JSON.parse(result.stdout);
  assert.equal(evidence.stages.length, jobs.length);
  assert.deepEqual(evidence.mergedCommits, ["abc", "def"]);
  jobs.at(-1)!.started_at = 0;
  assert.match(record().stderr, /overlapping stage data-release/);
  jobs.at(-1)!.conclusion = "skipped";
  assert.match(record().stderr, /missing stage data-release/);
});

test("only the primary v2 bundle is built, signed and logged", () => {
  assert.doesNotMatch(commands, /--format v1|V1_BUNDLE|-v1\.json/);
  assert.match(commands, /--sequence "\$SEQUENCE"/);
  assert.match(commands, /cosign verify-blob/);
  assert.match(commands, /append previous-log.jsonl --bundle "\$\{BUNDLE\}"/);
});

test("the fixed address only moves forward, after the dated release is published", {
  skip: process.platform === "win32" || spawnSync("sha256sum", ["--version"]).status !== 0,
}, async (t) => {
  const publish = job.steps.findIndex(({ id }) => id === "publish");
  const index = job.steps.findIndex(({ name }) => name === "Point the fixed address at the newest data release");
  assert.ok(publish >= 0 && index > publish);
  // Nothing that can fail for documentation reasons may sit between publication and the fixed address.
  assert.equal(index, publish + 1);
  const step = job.steps[index]!;
  assert.equal(step.if, "steps.publish.outputs.published == 'true'");

  const script = `gh() {
    case "$2" in
      view) return 1 ;;
      create) echo "create $3" >> calls ;;
      upload) shift 3; for file in "$@"; do [ "$file" = --clobber ] || echo "$file" >> calls; done ;;
    esac
  }
  curl() {
    while [ "$1" != --output ]; do shift; done
    cp "latest/\${2#latest-check/}" "$2"
  }
  cosign() { [ "$1" = verify-blob ]; }
  ${step.run}`;
  for (const [previous, moved] of [
    ["", true],
    ["data-v2026.11.21.9", true],
    ["data-v2026.11.22", false],
  ] as const) {
    const cwd = await stepDirectory(t);
    await mkdir(join(cwd, "out"));
    for (const name of [
      "bundle.json",
      "bundle.json.sigstore.json",
      "release-log.jsonl",
      "release-log.jsonl.sigstore.json",
    ])
      await writeFile(join(cwd, "out", name), name);
    await writeFile(join(cwd, "calls"), "");
    const result = runStep(cwd, script, {
      VERSION: "2026.11.21.10",
      BUNDLE: "out/bundle.json",
      PREVIOUS_TAG: previous,
      GITHUB_SHA: "0".repeat(40),
      GITHUB_SERVER_URL: "https://github.com",
      GITHUB_REPOSITORY: "velella-sh/ebb",
      OIDC_ISSUER: "issuer",
      IDENTITY_PATTERN: "signer",
    });
    assert.equal(result.status, 0, result.stderr);
    const calls = (await readFile(join(cwd, "calls"), "utf8")).split("\n").filter(Boolean).sort();
    assert.deepEqual(
      calls,
      moved
        ? [
            "create data-latest",
            "latest/ebb-data-latest.json",
            "latest/ebb-data-latest.json.sha256",
            "latest/ebb-data-latest.json.sigstore.json",
            "latest/release-log.jsonl",
            "latest/release-log.jsonl.sigstore.json",
          ]
        : [],
      previous,
    );
  }
});

test("the line index comes from a crawl of main, is built twice and is signed before attestation", () => {
  const names = job.steps.map(({ name }) => name);
  const at = names.indexOf("Build and sign the line index from the newest registry crawl");
  assert.ok(at >= 0 && at < names.indexOf("Attest every data release payload"));
  const run = job.steps[at]!.run!;
  assert.match(run, /branch=main&status=success/u);
  assert.match(run, /head_repository\.full_name == env\.GITHUB_REPOSITORY/u);
  assert.match(run, /cmp "\$INDEX" "\$RUNNER_TEMP\/again\.idx"/u);
  assert.match(run, /cosign sign-blob[^\n]*"\$INDEX"/u);
});

test("the dependency graph is built from raw crawl packages, replayed and verified before publication", () => {
  const at = job.steps.findIndex(({ name }) => name === "Build and sign the line index from the newest registry crawl");
  const release = job.steps.findIndex(({ id }) => id === "publish");
  assert.ok(at >= 0 && at < release);
  const run = job.steps[at]!.run!;
  assert.match(run, /packages\+=\("\$RUNNER_TEMP\/crawl\/\$registry\/\$registry\.jsonl\.gz"\)/u);
  assert.equal(
    run.match(/node dist\/tools\/release\/build-dependency-graph\.js[^\n]*"\$\{packages\[@\]\}"/gu)?.length,
    2,
  );
  assert.match(run, /for kind in dependencies dependency-history; do/u);
  // Only the history graph may be left out; the writer writes no file when it fails.
  assert.match(run, /\[ "\$kind" = dependency-history \] \|\| exit 1/u);
  assert.match(run, /if \[ "\$kind" = dependency-history \]; then options\+=\(--history\); fi/u);
  assert.match(run, /cmp "\$graph" "\$replay"\n\s*cosign sign-blob/u);
  assert.match(run, /cosign verify-blob\s+\\\n\s*--bundle "\$graph\.sigstore\.json"[\s\S]*"\$graph"/u);
  const latest = job.steps.find(({ name }) => name === "Point the fixed address at the newest data release")?.run ?? "";
  assert.match(latest, /for kind in dependencies dependency-history; do/u);
  assert.match(latest, /latest\/ebb-\$\{kind\}-latest\.idx\.sigstore\.json/u);
});
