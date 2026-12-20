import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";

import { importers } from "../tools/importers/index.js";

const read = (path: string) => readFile(resolve(path), "utf8");

test("docs/IMPORTERS.md lists every registered importer with its registry", async () => {
  const text = await read("docs/IMPORTERS.md");
  const rows = new Map(
    [...text.matchAll(/^\| `([a-z0-9-]+)` \| `([a-z0-9-]+)` \|/gm)].map((match) => [match[1]!, match[2]!]),
  );
  assert.deepEqual([...rows.keys()].sort(), importers.map((importer) => importer.id).sort());
  for (const importer of importers) assert.equal(rows.get(importer.id), importer.ecosystem, importer.id);
});

test("every command and file path in docs/IMPORTERS.md exists", async () => {
  const text = await read("docs/IMPORTERS.md");
  for (const script of new Set(
    [...text.matchAll(/node (dist\/tools\/importers\/[a-z-]+\.js)/g)].map((match) => match[1]!),
  )) {
    await access(resolve(script));
  }
  for (const path of new Set(
    [...text.matchAll(/`(tools\/importers\/[a-z-]+\.ts|tests\/importers\/[A-Za-z<>./-]+)`/g)].map((match) => match[1]!),
  )) {
    if (path.includes("<")) continue;
    await access(resolve(path));
  }
  for (const link of new Set(
    [...text.matchAll(/\]\((\.\.\/[^)#]+|[A-Za-z0-9_./-]+\.md)[^)]*\)/g)].map((match) => match[1]!),
  )) {
    await access(resolve("docs", link));
  }
});

test("the candidate lists the doc names are the ones the importers use", async () => {
  const text = await read("docs/IMPORTERS.md");
  for (const file of ["npm-candidates", "osv-candidates", "pypi-candidates", "github-actions-candidates"]) {
    assert.ok(text.includes(`tools/importers/${file}.ts`), file);
    await access(resolve(`tools/importers/${file}.ts`));
  }
});

test("other docs point to the importer guide", async () => {
  assert.match(await read("README.md"), /\(docs\/IMPORTERS\.md\)/);
  assert.match(await read("docs/RULES.md"), /\(IMPORTERS\.md\)/);
  assert.match(await read("CONTRIBUTING.md"), /docs\/IMPORTERS\.md/);
});

/**
 * Registered importers that stay out of `.github/workflows/importers.yml` even when their
 * registry file exists: their source rejects automated fetches (android-1), or no detector
 * or registry test can use the rules they draft yet (kubernetes-2), so a weekly pull
 * request would only be noise. Keep them in `tools/importers/index.ts` for local `--replay`
 * / hand runs. distro-packages stays unscheduled until its drafts pass the evidence gates. Terraform provider evidence and drafts run in the separate monthly schema workflow.
 * JVM vendor promotions require manual review of each distribution’s policy and its image links.
 * Document each row in docs/IMPORTERS.md.
 */
const UNSCHEDULED_IMPORTERS = new Set([
  "android-1",
  "distro-packages",
  "jvm-vendors",
  "kubernetes-2",
  "terraform-2",
  "terraform-3",
]);

test("the weekly workflow runs every schedulable importer whose registry file exists, and nothing else", async () => {
  const { existsSync } = await import("node:fs");
  const { isRegistryFile } = await import("../src/rule-lint.js");
  const { parse } = await import("yaml");
  const workflow = parse(await read(".github/workflows/importers.yml")) as {
    permissions: unknown;
    jobs: {
      "ranked-npm": { uses: string; with: { weekly: boolean } };
      draft: {
        permissions: Record<string, string>;
        strategy: { matrix: string };
      };
      propose: { permissions: Record<string, string>; strategy: { matrix: string } };
    };
  };
  for (const id of UNSCHEDULED_IMPORTERS) {
    assert.ok(
      importers.some((importer) => importer.id === id),
      `${id} must stay registered for local runs`,
    );
  }
  const expected = importers
    .filter((importer) => {
      const file = `${importer.ecosystem}.json`;
      return isRegistryFile(file) && existsSync(resolve("registry", file)) && !UNSCHEDULED_IMPORTERS.has(importer.id);
    })
    .map((importer) => [importer.id, importer.ecosystem])
    .sort();
  function matrixOptions<T>(expression: string, count: number): T[] {
    assert.match(expression, /\(inputs\.k8s-helm-only \|\| inputs\.helm-chart\)/);
    const entries = expression.split("'").filter((entry) => entry.startsWith("{"));
    assert.equal(entries.length, count);
    return entries.map((entry) => JSON.parse(entry) as T);
  }
  const [expandedDraft, scopedDraft, weeklyDraft] = matrixOptions<{
    include: { importer: string; ecosystem: string }[];
  }>(workflow.jobs.draft.strategy.matrix, 3);
  const [expandedPropose, npmPropose, scopedPropose, weeklyPropose] = matrixOptions<{ importer: string[] }>(
    workflow.jobs.propose.strategy.matrix,
    4,
  );
  const npm = parse(await read(".github/workflows/npm-ranked.yml"));
  assert.equal(workflow.jobs["ranked-npm"].uses, "./.github/workflows/npm-ranked.yml");
  assert.equal(workflow.jobs["ranked-npm"].with.weekly, true);
  assert.deepEqual(npm.jobs.review.permissions, { contents: "read" });
  assert.ok(npm.jobs.review.steps.some(({ run }: { run?: string }) => run?.includes("npm-versions.js --mode both")));
  const acquired = npm.jobs.review.steps.flatMap(
    (step: { with?: { name?: string } }) => /^safety-observation-(npm-.+)$/.exec(step.with?.name ?? "")?.slice(1) ?? [],
  ) as string[];
  assert.deepEqual([...npmPropose!.importer].sort(), [...acquired].sort());
  const drafted = [
    ...weeklyDraft!.include.map(({ importer, ecosystem }) => [importer, ecosystem]),
    ...acquired.map((importer) => [importer, "npm"]),
  ].sort();
  assert.deepEqual(drafted, expected);
  assert.deepEqual(
    [...weeklyPropose!.importer].sort(),
    expected.map(([id]) => id),
  );
  assert.deepEqual(expandedPropose!.importer, ["dotnet-2", "go-2", "php-2", "rust-2"]);
  assert.deepEqual(expandedDraft!.include, [
    { importer: "dotnet-2", ecosystem: "dotnet" },
    { importer: "go-2", ecosystem: "go" },
    { importer: "php-2", ecosystem: "php" },
    { importer: "rust-2", ecosystem: "rust" },
  ]);
  assert.deepEqual(scopedPropose!.importer, ["kubernetes-gates", "helm-deprecated"]);
  assert.deepEqual(
    scopedDraft!.include,
    scopedPropose!.importer.map((importer) => ({
      importer,
      ecosystem: importer === "helm-deprecated" ? "helm-charts" : "kubernetes",
    })),
  );
  for (const id of UNSCHEDULED_IMPORTERS) {
    assert.ok(!drafted.some(([importerId]) => importerId === id), `${id} must not be in the draft matrix`);
  }
  // Least privilege: nothing by default, read-only drafting, and write access only where the pull request is opened.
  assert.deepEqual(workflow.permissions, {});
  assert.deepEqual(workflow.jobs.draft.permissions, { contents: "read" });
  assert.deepEqual(workflow.jobs.propose.permissions, { contents: "write", "pull-requests": "write" });
});

test("the weekly NuGet catalog scan and manual ranked review use separate inputs", async () => {
  const { parse } = await import("yaml");
  const workflow = parse(await read(".github/workflows/nuget-drafts.yml"));
  const reusable = parse(await read(".github/workflows/_importer.yml"));
  assert.equal(workflow.on.schedule, undefined);
  const weekly = await read(".github/workflows/importers.yml");
  assert.match(weekly, /--nuget-catalog-state .cache\/nuget-catalog\/state.json/);
  assert.ok(workflow.on.workflow_dispatch);
  assert.equal(workflow.jobs.propose.uses, "./.github/workflows/_importer.yml");
  assert.equal(workflow.jobs.propose.with.importer, "dotnet-2");
  assert.deepEqual(reusable.jobs.draft.permissions, { contents: "read" });
  assert.equal(workflow.jobs.publish, undefined);
  assert.ok(
    reusable.jobs.draft.steps.some(({ run }: { run?: string }) =>
      run?.includes("--nuget-selection tools/importers/selection/nuget-top.json"),
    ),
  );
  // Promotion goes through the pull request path and its required checks, never a direct push to main.
  assert.deepEqual(workflow.jobs.propose.permissions, { contents: "write", "pull-requests": "write" });
  assert.equal(reusable.jobs.propose.needs, "draft");
  const proposeSteps = reusable.jobs.propose.steps as { run?: string; uses?: string }[];
  assert.ok(proposeSteps.some(({ run }) => run?.includes('tools/safety/promote.sh "$IMPORTER"')));
  assert.ok(proposeSteps.some(({ uses }) => uses === "./.github/actions/importer-safety"));
  assert.ok(!proposeSteps.some(({ run }) => /git push\b.*\bmain\b/.test(run ?? "")));
});
