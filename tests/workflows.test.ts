import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

const digest = /@sha256:[a-f0-9]{64}$/;

function checkInstalls(script: string, path: string): void {
  for (const line of script.replace(/\\\n\s*/g, " ").split("\n")) {
    if (line.trimStart().startsWith("#")) continue;
    assert.doesNotMatch(line, /\bnpm\s+(?:install|i|add)\b/, `${path}: ${line}`);
    if (/\bpip(?:3)?\s+install\b/.test(line)) assert.match(line, /--require-hashes\b/, `${path}: ${line}`);
    assert.doesNotMatch(line, /\b(?:npx|go\s+install)\s/, `${path}: ${line}`);
    if (/\b(?:docker|podman)\s+(?:pull|run)\s/.test(line)) {
      assert.match(line, /@sha256:[a-f0-9]{64}(?:\s|$)/, `${path}: ${line}`);
    }
  }
}

function checkWorkflow(node: unknown, path: string): void {
  if (!node || typeof node !== "object") return;
  for (const [key, value] of Object.entries(node)) {
    if (key === "uses" && typeof value === "string" && !value.startsWith("./")) {
      assert.match(value, value.startsWith("docker://") ? digest : /@[a-f0-9]{40}$/, path);
    } else if (key === "image" && typeof value === "string") {
      assert.match(value, digest, path);
    } else if (key === "run" && typeof value === "string") {
      checkInstalls(value, path);
    } else {
      checkWorkflow(value, path);
    }
  }
}

test("workflow dependencies and CI install commands are pinned", async () => {
  const files = execFileSync(
    "git",
    ["ls-files", "-z", ".github/workflows", ".github/actions", ".github/npm", "tools", "**/Dockerfile"],
    { encoding: "utf8" },
  ).split("\0");
  for (const path of files) {
    if (/^\.github\/(?:actions|workflows).+\.ya?ml$/.test(path)) {
      checkWorkflow(parse(await readFile(path, "utf8")), path);
    } else if (/^tools\/.+\.ts$/.test(path)) {
      // Release scripts start commands with argument arrays, so match that shape.
      assert.doesNotMatch(
        await readFile(path, "utf8"),
        /\b(?:run|capture|succeeds|execFileSync|spawnSync)\(\s*"(?:npx"|npm"\s*,\s*\[\s*"(?:install|i|add)"|pip3?"\s*,\s*\[\s*"install")/,
        path,
      );
    } else if (path.endsWith("/Dockerfile")) {
      for (const [, image] of (await readFile(path, "utf8")).matchAll(/^FROM\s+(\S+)/gim)) {
        if (image !== "scratch") assert.match(image!, digest, path);
      }
    } else if (path.startsWith(".github/npm/") && path.endsWith("/package-lock.json")) {
      const lock = JSON.parse(await readFile(path, "utf8")) as { packages: Record<string, { integrity: string }> };
      for (const [name, entry] of Object.entries(lock.packages)) {
        if (name) assert.match(entry.integrity, /^sha512-/, `${path}: ${name}`);
      }
    }
  }
});

test("floating installs are rejected even in offline or lock-only steps", () => {
  for (const run of [
    "npm install --offline pkg",
    "npm i --package-lock-only pkg",
    "pip install pkg",
    "go install pkg@latest",
    "docker run python:3.8",
  ]) {
    assert.throws(() => checkWorkflow({ steps: [{ run }] }, "floating fixture"), /floating fixture/);
  }
});

test("an unpinned action is rejected", () => {
  assert.throws(
    () => checkWorkflow(parse("steps:\n  - uses: actions/checkout@v7"), "unpinned fixture"),
    /unpinned fixture/,
  );
});

type Permissions = Record<string, "none" | "read" | "write">;
type Workflow = {
  permissions?: Permissions;
  jobs: Record<string, { permissions?: Permissions; uses?: string }>;
};

test("a caller grants every permission its reusable workflow asks for", async () => {
  const rank = { none: 0, read: 1, write: 2 };
  const read = async (file: string) => parse(await readFile(`.github/workflows/${file}`, "utf8")) as Workflow;
  const walk = async (file: string, granted: Permissions | undefined): Promise<void> => {
    const workflow = await read(file);
    for (const [id, job] of Object.entries(workflow.jobs)) {
      const asked = job.permissions ?? workflow.permissions ?? granted ?? {};
      for (const [scope, level] of Object.entries(granted ? asked : {}))
        assert.ok(rank[level] <= rank[granted?.[scope] ?? "none"], `${file}:${id} asks ${scope}: ${level}`);
      if (job.uses?.startsWith("./")) await walk(job.uses.split("/").at(-1) as string, asked);
    }
  };
  for (const file of await readdir(".github/workflows")) if (/\.ya?ml$/.test(file)) await walk(file, undefined);
});

test("workflow jobs declare permissions within the inventory's reviewed limits", async () => {
  const inventory = JSON.parse(await readFile("metrics/workflows/inventory.json", "utf8")) as {
    workflows: { file: string; jobs: Record<string, { permissions: Permissions }> }[];
  };
  const limits = new Map(inventory.workflows.map(({ file, jobs }) => [file, jobs]));
  const rank = { none: 0, read: 1, write: 2 };
  const directory = ".github/workflows";
  const workflows = new Map<string, Workflow>();
  for (const file of (await readdir(directory)).filter((entry) => /\.ya?ml$/.test(entry))) {
    const contents = await readFile(`${directory}/${file}`, "utf8");
    workflows.set(file, parse(contents) as Workflow);
  }
  for (const [file, workflow] of workflows) {
    assert.ok(
      workflow.permissions && typeof workflow.permissions === "object",
      `${file}: explicit permissions required`,
    );
    checkWorkflow(workflow, file);
    for (const [id, job] of Object.entries(workflow.jobs)) {
      const location = `${file}:${id}`;
      const permissions = job.permissions ?? workflow.permissions;
      assert.ok(permissions && typeof permissions === "object", `${location}: use explicit scopes`);
      let allowed = limits.get(file)?.[id]?.permissions ?? {};
      if (file === "_importer.yml" && id === "selection")
        allowed = limits.get("go-selection.yml")?.propose?.permissions ?? {};
      else if (file === "_importer.yml" && id === "declared")
        allowed = limits.get("declared-importer.yml")?.promote?.permissions ?? {};
      else if (file === "_importer.yml")
        allowed = limits.get("nuget-drafts.yml")?.[id === "dry-run" ? "draft" : id]?.permissions ?? {};
      if (file === "schedule.yml" && id === "data-release") allowed = { actions: "write" }; // Dispatch and poll only.
      if (file === "_e2e.yml" || file === "e2e.yml") allowed = { contents: "read" };
      // GitHub checks the called review job's read scope even for this monthly selection.
      if (file === "schedule.yml" && id === "npm") allowed = { ...allowed, actions: "read" };
      if (file === "_wait-for-data.yml") allowed = { actions: "read", "pull-requests": "read" };
      // These jobs were introduced or extended after the inventory was recorded.
      if (
        (file === "release-prepare.yml" && ["ready", "tag"].includes(id)) ||
        (file === "release.yml" && id === "prepare") ||
        (file === "release-verify.yml" && id === "verify")
      ) {
        allowed = { ...allowed, issues: "read", checks: "read" };
        if (file !== "release-prepare.yml" || id === "ready") allowed.actions = "read"; // Cross-check the main push and CI jobs.
      }
      if (file === "open-benchmark.yml" && id === "benchmark") allowed = { contents: "read" };
      if (file === "deploy-site.yml" && id === "merged") allowed = { "pull-requests": "read" };
      if (file === "deploy-site.yml" && id === "notify") allowed = { issues: "write" };
      if (file === "jsr-recovery.yml" && id === "publish")
        allowed = { contents: "read", attestations: "read", "id-token": "write" };
      if ((file === "mcp-registry.yml" && id === "publish") || (file === "release.yml" && id === "mcp-registry"))
        allowed = { contents: "read", "id-token": "write" };
      if (file === "release-verify.yml" && id === "close-milestone") allowed = { issues: "write" };
      if (file === "release-verify.yml" && id === "record") allowed = { ...allowed, actions: "read" }; // Downloads main CI evidence.
      // Read the run's job links and the checked-in metrics template.
      if (file === "autopilot.yml" && id === "triage")
        allowed = {
          contents: "read",
          issues: "write",
          "pull-requests": "write",
          checks: "read",
          statuses: "read",
          actions: "read",
        };
      if (file === "issue-to-rule.yml" && id === "draft") allowed = { contents: "read", issues: "write" };
      if (file === "contrib-verify.yml" && id === "inspect") allowed = { contents: "read" };
      if (file === "contrib-merge.yml" && ["candidates", "verify"].includes(id))
        allowed = {
          contents: "read",
          actions: "read",
          "pull-requests": "read",
          checks: id === "verify" ? "write" : "none",
          statuses: id === "verify" ? "read" : "none",
          issues: id === "verify" ? "write" : "read",
        };
      if (file === "schedule.yml" && id === "release-check") allowed = { contents: "read", actions: "read" };
      if (file === "schedule.yml" && id === "osv-lines") allowed = { contents: "read" };
      if (file === "schedule.yml" && id === "deadlines") allowed = { actions: "read" };
      if (file === "precision.yml" && id === "audit")
        allowed = { contents: "read", checks: "read", "pull-requests": "read" };
      if (file === "mutation.yml" && id === "mutation") allowed = { contents: "read" };
      if (file === "tree-accuracy.yml" && id === "measure") allowed = { contents: "read" };
      if (file === "ci.yml" && id === "check") allowed = { ...allowed, actions: "read" }; // Reads main's flaky-test artifact.
      if (file === "ci.yml" && id === "contracts") allowed = { contents: "read" }; // Reads published releases.
      if (file === "ci.yml" && id === "test") allowed = { contents: "read", actions: "read" }; // Same artifact.
      if (file === "ci.yml" && id === "lint") allowed = { contents: "read" };
      if (file === "ci.yml" && id === "site") allowed = { contents: "read" };
      if (file === "ci.yml" && ["changes", "rust", "rust-windows"].includes(id)) allowed = { contents: "read" };
      if ((file === "rust-macos.yml" && id === "rust") || (file === "release.yml" && id === "rust-macos"))
        allowed = { contents: "read" };
      if (file === "rust-release.yml") {
        allowed = { contents: "read" };
        if (["npm", "crates", "mcp-registry"].includes(id)) allowed["id-token"] = "write";
        if (id === "github-release") allowed = { contents: "write", "id-token": "write", attestations: "write" };
      }
      if (
        (file === "schedule.yml" || job.uses === "./.github/workflows/_e2e.yml") &&
        job.uses?.startsWith(`./${directory}/`)
      ) {
        const callee = workflows.get(job.uses.slice(directory.length + 3));
        assert.ok(callee, `${location}: missing reusable workflow`);
        allowed = {};
        for (const calledJob of Object.values(callee.jobs)) {
          for (const [scope, level] of Object.entries(calledJob.permissions ?? callee.permissions ?? {})) {
            if (rank[level] > rank[allowed[scope] ?? "none"]) allowed[scope] = level;
          }
        }
      }
      for (const [scope, level] of Object.entries(permissions)) {
        assert.ok(rank[level] <= rank[allowed[scope] ?? "none"], `${location}: ${scope}: ${level} exceeds inventory`);
      }
    }
  }
});

const load = async (name: string) => parse(await readFile(`.github/workflows/${name}.yml`, "utf8"));

test("selection publishers use the artifact produced by their own acquisition job", async () => {
  const shared = await load("_importer");
  const handlers = shared.jobs.selection.steps.filter((step: { name?: string }) => step.name);
  const callers = [
    "actions-top",
    "go-selection",
    "helm-selection",
    "npm-ranked",
    "nuget-selection",
    "packagist-selection",
    "pypi-selection",
    "top-packages",
  ];
  assert.equal(handlers.length, callers.length);
  for (const file of callers) {
    const { jobs, on } = await load(file);
    assert.equal(on.schedule, undefined);
    const call = jobs.propose ?? jobs.publish ?? jobs["publish-selection"];
    assert.equal(call.uses, "./.github/workflows/_importer.yml");
    assert.equal(call.with.operation, "selection");
    const artifact = call.with.importer;
    assert.ok(
      jobs[call.needs].steps.some(
        (step: { uses?: string; with?: { name?: string } }) =>
          step.uses?.startsWith("actions/upload-artifact@") && step.with?.name === artifact,
      ),
      file,
    );
    assert.equal(
      handlers.filter((step: { if: string }) => step.if === `inputs.importer == '${artifact}'`).length,
      1,
      file,
    );
  }
});

function safeCheckout(workflow: Workflow) {
  for (const job of Object.values(workflow.jobs)) {
    if (!Object.values(job.permissions ?? workflow.permissions ?? {}).includes("write")) continue;
    for (const step of (job as { steps?: { uses?: string; with?: { ref?: string } }[] }).steps ?? []) {
      if (!step.uses?.startsWith("actions/checkout@")) continue;
      const ref = step.with?.ref;
      if (ref) assert.doesNotMatch(ref, /pull_request.*head|head_ref|head_sha|refs\/pull\/|matrix\.pr/i);
      else if ("pull_request" in (workflow as Workflow & { on: object }).on) {
        const permissions = job.permissions ?? workflow.permissions!;
        // CodeQL needs SARIF upload permission. It cannot write repository contents or PRs.
        if (Object.entries(permissions).every(([scope, value]) => value !== "write" || scope === "security-events"))
          continue;
        assert.match(
          (job as { if?: string }).if ?? "",
          /github.event_name != 'pull_request'|github.event_name == '(push|workflow_dispatch)'|github.ref == 'refs\/heads\/main'|needs.period.outputs.publish == 'true'/,
        );
      }
    }
  }
}
test("write-enabled jobs never check out pull request heads", async () => {
  for (const file of await readdir(".github/workflows")) {
    if (file.endsWith(".yml")) safeCheckout(parse(await readFile(".github/workflows/" + file, "utf8")));
  }
  assert.throws(() =>
    safeCheckout(
      parse(
        "permissions: {contents: write}\njobs:\n  bad:\n    steps:\n      - uses: actions/checkout@v7\n        with:\n          ref: ${{ github.event.pull_request.head.sha }}",
      ),
    ),
  );
});

test("automatic contribution jobs keep fork data separate from trusted code and credentials", async () => {
  const inspect = await load("contrib-verify");
  const merge = await load("contrib-merge");
  const issue = await load("issue-to-rule");
  assert.deepEqual(Object.keys(inspect.on), ["pull_request"]);
  assert.deepEqual(Object.keys(merge.on).sort(), ["schedule", "workflow_run"]);
  assert.deepEqual(merge.on.workflow_run.workflows, ["Inspect contribution"]);
  assert.deepEqual(Object.keys(issue.on), ["issues"]);
  assert.deepEqual(inspect.permissions, { contents: "read" });
  assert.deepEqual(merge.permissions, { contents: "read", "pull-requests": "read", actions: "read", issues: "read" });
  assert.deepEqual(issue.permissions, { contents: "read", issues: "write" });
  assert.deepEqual(merge.jobs.verify.permissions, {
    ...merge.permissions,
    issues: "write",
    checks: "write",
    statuses: "read",
  });
  for (const [workflow, jobs] of [
    [inspect, ["inspect"]],
    [merge, ["candidates", "verify"]],
    [issue, ["draft"]],
  ] as const) {
    assert.deepEqual(Object.keys(workflow.jobs).sort(), jobs);
    for (const id of jobs) {
      const job = workflow.jobs[id];
      if (id !== "verify") assert.equal(job.permissions, undefined);
      const steps: { uses?: string; with?: Record<string, unknown>; run?: string; env?: object; if?: string }[] =
        job.steps;
      const checkouts = steps.filter((step) => step.uses?.startsWith("actions/checkout@"));
      assert.equal(checkouts.length, id === "candidates" ? 0 : 1);
      for (const checkout of checkouts) {
        assert.equal(
          checkout.with?.ref,
          id === "inspect" ? "${{ github.event.pull_request.base.sha }}" : id === "verify" ? "main" : undefined,
        );
        assert.equal(checkout.with?.["persist-credentials"], false);
        assert.equal(checkout.with?.repository, undefined);
      }
      for (const step of steps) {
        assert.doesNotMatch(
          step.run ?? "",
          /\$\{\{\s*github\.event|git\s+checkout\b|git\s+switch(?! --detach FETCH_HEAD)/,
        );
        assert.ok(!step.uses?.startsWith("actions/download-artifact@"));
      }
      const privileged = steps.filter((step) => JSON.stringify(step.env ?? {}).includes("secrets."));
      assert.equal(privileged.length, id === "verify" ? 2 : id === "draft" ? 1 : 0);
      for (const step of privileged) {
        assert.ok(Object.values(step.env!).includes("${{ secrets.EBB_DATA_AUTOMATION_TOKEN }}"));
      }
      if (id === "verify") {
        assert.equal(privileged[0]?.if, "steps.inspect.outputs.eligible == 'true'");
        assert.equal(privileged[0]?.run, "node dist/tools/contrib/merge.js publish");
        assert.equal(privileged[1]?.if, "steps.merge.outputs.merged && !steps.merge.outputs.issue");
      }
      if (id === "draft") assert.equal(privileged[0]?.run, "node dist/tools/issue-to-rule/open.js");
    }
    assert.equal(
      JSON.stringify(workflow).match(/secrets\./g)?.length ?? 0,
      workflow === merge ? 2 : workflow === issue ? 1 : 0,
    );
  }
});

test("scheduled importer observations are read-only and promotion requires main and a safety decision", async () => {
  const shared = await load("_importer");
  const caller = await load("importers");
  for (const job of [caller.jobs.draft, shared.jobs.draft, shared.jobs["dry-run"]]) {
    assert.deepEqual(job.permissions, { contents: "read" });
    assert.doesNotMatch(JSON.stringify(job), /secrets\./);
  }
  const { propose, declared } = shared.jobs;
  assert.equal(caller.jobs.propose.uses, "./.github/workflows/_importer.yml");
  assert.deepEqual(propose.permissions, { contents: "write", "pull-requests": "write" });
  assert.match(propose.if, /&& inputs\.promote && !inputs\.dry-run && github\.ref == 'refs\/heads\/main'/);
  const policy = propose.steps.findIndex((step: { id?: string }) => step.id === "policy");
  assert.equal(propose.steps[policy]?.uses, "./.github/actions/importer-safety");
  const publish = propose.steps[policy + 1];
  assert.match(publish.run, /tools\/safety\/promote\.ts/);
  assert.equal(
    publish.if,
    "steps.policy.outputs.decision == 'candidate' || (!inputs.candidates-only && steps.policy.outputs.decision != '')",
  );
  assert.equal(
    declared.steps.at(-1).if,
    "github.ref_name == github.event.repository.default_branch && vars.EBB_DECLARED_WEEKLY == 'true'",
  );
});

test("Daily and push Pages builds both require a confirmed main merge", async () => {
  const { on, jobs } = parse(await readFile(".github/workflows/deploy-site.yml", "utf8"));
  assert.deepEqual(Object.keys(on).sort(), ["push", "schedule"]);
  assert.deepEqual(on.schedule, [{ cron: "17 3 * * *" }]);
  assert.deepEqual(on.push.branches, ["main"]);
  assert.ok(on.push.paths.includes("docs/**"));
  assert.equal(jobs.build.needs, "merged");
  assert.equal(jobs.build.if, "needs.merged.outputs.confirmed == 'true'");
  assert.equal(jobs.deploy.needs, "build");
  assert.equal(jobs.deploy.if, "github.ref == 'refs/heads/main'");
  const lookup = jobs.merged.steps[0].run;
  assert.match(lookup, /\.base.ref == "main" and \.merged_at != null and \.merge_commit_sha == \$sha/);
});

test("The Pages deploy reuses the built tools and never cancels a running deploy", async () => {
  const { concurrency, jobs } = parse(await readFile(".github/workflows/deploy-site.yml", "utf8"));
  assert.equal(concurrency["cancel-in-progress"], false);
  const runs = jobs.deploy.steps.map((step: { run?: string }) => step.run ?? "").join("\n");
  assert.doesNotMatch(runs, /npm run build/);
  const artifact = (steps: { uses?: string; with?: { name?: string } }[], action: string) =>
    steps.some((step) => step.uses?.startsWith(`actions/${action}@`) && step.with?.name === "site-tools-dist");
  assert.ok(artifact(jobs.build.steps, "upload-artifact"));
  assert.ok(artifact(jobs.deploy.steps, "download-artifact"));
});

const ciScript = async (job: string, step: string): Promise<string> =>
  (await load("ci")).jobs[job].steps.find((entry: { name?: string }) => entry.name === step).run;

test("CI classifies a pull request into its Rust, TypeScript and browser halves", async (t) => {
  const script = await ciScript("changes", "Classify the change set");
  const directory = await mkdtemp(join(tmpdir(), "ebb-changes-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: directory });
  git("init", "--quiet");
  git("commit", "--quiet", "--allow-empty", "-m", "base");
  const classify = async (files: string[], event = "pull_request") => {
    for (const file of files) {
      await mkdir(dirname(join(directory, file)), { recursive: true });
      await writeFile(join(directory, file), event);
    }
    git("add", "-A");
    git("commit", "--quiet", "--allow-empty", "-m", "change");
    const output = join(directory, ".git", "output");
    await writeFile(output, "");
    execFileSync("bash", ["-e", "-c", script], {
      cwd: directory,
      env: { ...process.env, EVENT_NAME: event, GITHUB_OUTPUT: output },
    });
    git("reset", "--quiet", "--hard", "HEAD^");
    return (await readFile(output, "utf8")).trim().replaceAll("\n", " ");
  };
  const all = "rust=true typescript=true browser=true";
  assert.equal(await classify(["crates/ebb/src/a.rs", "Cargo.lock"]), "rust=true typescript=false browser=false");
  assert.equal(await classify(["tools/a.ts"]), "rust=false typescript=true browser=false");
  assert.equal(await classify(["src/a.ts"]), "rust=false typescript=true browser=true");
  assert.equal(await classify(["rust/README.md", "tools/a.ts"]), "rust=true typescript=true browser=false");
  assert.equal(await classify([".github/workflows/ci.yml"]), all);
  assert.equal(await classify([]), all);
  assert.equal(await classify(["crates/a.rs"], "push"), all);
});

test("the required check accepts a skip only from a job that changes turned off", async () => {
  const script = await ciScript("check", "Require every check");
  const needs: string[] = (await load("ci")).jobs.check.needs;
  const passes = (results: Record<string, string>, outputs = { rust: "true", typescript: "true" }) => {
    const value = Object.fromEntries(needs.map((id) => [id, { result: results[id] ?? "success", outputs: {} }]));
    value.changes = { result: results.changes ?? "success", outputs };
    const env = { ...process.env, NEEDS: JSON.stringify(value) };
    return spawnSync("bash", ["-e", "-c", script], { env }).status === 0;
  };
  assert.ok(passes({}));
  assert.ok(passes({ test: "skipped" }, { rust: "true", typescript: "false" }));
  assert.ok(passes({ rust: "skipped", "rust-windows": "skipped" }, { rust: "false", typescript: "true" }));
  for (const id of needs) {
    assert.equal(passes({ [id]: "failure" }), false, id);
    assert.equal(passes({ [id]: "cancelled" }), false, id);
    assert.equal(passes({ [id]: "skipped" }), false, id);
  }
  assert.equal(passes({ lint: "skipped" }, { rust: "false", typescript: "false" }), false);
  assert.equal(passes({ changes: "failure", test: "skipped", rust: "skipped" }, { rust: "", typescript: "" }), false);
});

test("the browser image matches the installed playwright", async () => {
  const lock = JSON.parse(await readFile("package-lock.json", "utf8")) as {
    packages: Record<string, { version: string }>;
  };
  const version = lock.packages["node_modules/playwright"]!.version;
  assert.ok((await ciScript("test", "Run browser tests without network")).includes(`/playwright:v${version}-noble@`));
});

test("a release does not publish without the macOS build, and no merge waits for it", async () => {
  assert.equal((await load("release")).jobs["rust-macos"].uses, "./.github/workflows/rust-macos.yml");
  assert.ok((await load("release")).jobs.publish.needs.includes("rust-macos"));
  assert.doesNotMatch(await readFile(".github/workflows/ci.yml", "utf8"), /runs-on: macos|uses: \.\/.*rust-macos/);
});
