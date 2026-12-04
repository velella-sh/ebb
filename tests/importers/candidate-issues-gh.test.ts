import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";

import { defaultGitHubRunner } from "../../tools/importers/candidate-issues.js";

/** Puts a fake `gh` first on PATH that records its arguments and prints whatever the test queued. */
async function withFakeGh(
  stdout: string,
  run: (argsFile: string, labelArgsFile: string) => Promise<void>,
  options: { labels?: string[]; failLabelLookup?: boolean } = {},
) {
  const dir = await mkdtemp(join(tmpdir(), "ebb-gh-"));
  const argsFile = join(dir, "args.txt");
  const labelArgsFile = join(dir, "label-args.txt");
  const script = join(dir, "gh");
  const labels = (options.labels ?? ["candidate", "npm"]).map((name) => ({ name }));
  await writeFile(
    script,
    `#!/bin/sh
if [ "$1" = label ]; then
  printf '%s\\n' "$@" > "${labelArgsFile}"
  ${options.failLabelLookup ? "exit 1" : ""}
  cat <<'EOF'
${JSON.stringify(labels)}
EOF
  exit
fi
printf '%s\\n' "$@" > "${argsFile}"
cat <<'EOF'
${stdout}
EOF
`,
  );
  await chmod(script, 0o755);
  const old = process.env.PATH ?? "";
  process.env.PATH = `${dir}${delimiter}${old}`;
  try {
    await run(argsFile, labelArgsFile);
  } finally {
    process.env.PATH = old;
    await rm(dir, { recursive: true, force: true });
  }
}

const issue = {
  ruleId: "example.rule",
  title: "T",
  body: "<!-- ebb-rule-candidate: example.rule -->",
  labels: ["candidate", "npm"],
} as Parameters<typeof defaultGitHubRunner.createIssue>[0];

test("listExistingIssues asks gh for every issue and parses the JSON", async () => {
  const issues = [{ number: 7, title: "x", body: "", state: "OPEN", labels: [] }];
  await withFakeGh(JSON.stringify(issues), async (argsFile) => {
    assert.deepEqual(await defaultGitHubRunner.listExistingIssues(), issues);
    const args = (await readFile(argsFile, "utf8")).trim().split("\n");
    assert.deepEqual(args.slice(0, 4), ["issue", "list", "--state", "all"]);
    const projection = args[args.indexOf("--jq") + 1];
    assert.match(projection ?? "", /^map\(\.body .*ebb-rule-candidate:/u);
    assert.ok(!args.includes("--repo"));
  });
  await withFakeGh("[]", async (argsFile) => {
    await defaultGitHubRunner.listExistingIssues("o/r");
    assert.deepEqual((await readFile(argsFile, "utf8")).trim().split("\n").slice(-2), ["--repo", "o/r"]);
  });
});

test("createIssue returns the new issue's number and URL", async () => {
  await withFakeGh("https://github.com/o/r/issues/42", async (argsFile) => {
    assert.deepEqual(await defaultGitHubRunner.createIssue(issue, "o/r"), {
      number: 42,
      url: "https://github.com/o/r/issues/42",
    });
    const args = (await readFile(argsFile, "utf8")).trim().split("\n");
    assert.deepEqual(args.slice(0, 7), ["issue", "create", "--title", "T", "--body", issue.body, "--label"]);
    assert.equal(args[7], "candidate,npm");
    assert.deepEqual(args.slice(-2), ["--repo", "o/r"]);
  });
});

test("createIssue omits the number when gh prints something that is not an issue URL", async () => {
  await withFakeGh("created", async () => {
    assert.deepEqual(await defaultGitHubRunner.createIssue(issue), { url: "created" });
  });
});

test("createIssue preserves the candidate marker and skips unavailable labels with a warning", async (t) => {
  const warning = t.mock.method(console, "warn", (_message: string) => {});
  await withFakeGh(
    "https://github.com/o/r/issues/42",
    async (argsFile, labelArgsFile) => {
      await defaultGitHubRunner.createIssue(issue, "o/r");
      const labelsArgs = (await readFile(labelArgsFile, "utf8")).trim().split("\n");
      assert.deepEqual(labelsArgs, ["label", "list", "--limit", "1000", "--json", "name", "--repo", "o/r"]);
      const args = (await readFile(argsFile, "utf8")).trim().split("\n");
      assert.equal(args[args.indexOf("--label") + 1], "candidate");
      assert.equal(args[args.indexOf("--body") + 1], issue.body);
    },
    { labels: ["candidate"] },
  );
  assert.equal(warning.mock.callCount(), 1);
  assert.match(warning.mock.calls[0]!.arguments[0], /example\.rule.*unavailable.*npm/u);
});

test("createIssue does not send an empty label argument or suppress lookup errors", async (t) => {
  t.mock.method(console, "warn", (_message: string) => {});
  await withFakeGh(
    "https://github.com/o/r/issues/42",
    async (argsFile) => {
      await defaultGitHubRunner.createIssue(issue);
      assert.ok(!(await readFile(argsFile, "utf8")).includes("--label"));
    },
    { labels: [] },
  );
  await withFakeGh(
    "https://github.com/o/r/issues/42",
    async (argsFile) => {
      await assert.rejects(defaultGitHubRunner.createIssue(issue), /gh label list/u);
      await assert.rejects(readFile(argsFile, "utf8"), { code: "ENOENT" });
    },
    { failLabelLookup: true },
  );
});
