import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { type CutoffMethod, sha256 } from "../../evals/cutoff/method.js";
import { readQuestions } from "../../evals/cutoff/questions.js";
import type { RecordedRun } from "../../evals/cutoff/recorded.js";
import { type CutoffMonth, measureCutoffMonth } from "../../tools/bench/cutoff-report.js";

const months = process.env.EBB_CUTOFF_PUBLIC_MONTHS;
const repository = "velella-sh/ebb";
const website = "https://velella.sh/ebb";

function pageContent(html: string) {
  const match = html.match(/<article\b[^>]*data-pagefind-body="true"[^>]*>([\s\S]*?)<\/article>/u);
  assert(match, "Expected the rendered documentation article.");
  return match[1]!;
}

async function download(path: string) {
  const response = await fetch(`${website}/${path}`, { signal: AbortSignal.timeout(30_000) });
  assert.equal(response.status, 200, path);
  return response.text();
}

test("two consecutive scheduled cutoff reports match signed data and a build of the merged site", {
  skip: !months,
  timeout: 180_000,
}, async () => {
  const [first, second, extra] = months!.split(",");
  assert(first && second && !extra && [first, second].every((month) => /^\d{4}-(0[1-9]|1[0-2])$/u.test(month)));
  const next = new Date(`${first}-01T00:00:00.000Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  assert.equal(next.toISOString().slice(0, 7), second, "Expected consecutive months.");
  const site = process.env.EBB_SITE_BUILT_HTML;
  assert(site, "Supply the local site build for the merged commit in EBB_SITE_BUILT_HTML.");
  const runs = JSON.parse(
    execFileSync(
      "gh",
      [
        "api",
        "--paginate",
        "--slurp",
        `repos/${repository}/actions/workflows/cutoff-record.yml/runs?event=schedule&status=success&per_page=100`,
      ],
      { encoding: "utf8" },
    ),
  ) as { workflow_runs: { id: number; created_at: string; run_attempt: number }[] }[];
  const history = JSON.parse(await readFile("evals/cutoff/history.json", "utf8")) as CutoffMonth[];
  for (const path of ["cutoff-report", `cutoff-report/${first}`, `cutoff-report/${second}`]) {
    const local: string = await readFile(join(site, path, "index.html"), "utf8");
    assert.equal(sha256(pageContent(await download(`${path}/`))), sha256(pageContent(local)), path);
  }
  for (const month of [first, second]) {
    const release = `cutoff-${month}-01`;
    const notes = execFileSync(
      "gh",
      ["release", "view", release, "--repo", repository, "--json", "body", "--jq", ".body"],
      { encoding: "utf8" },
    );
    assert(
      runs.some(({ workflow_runs }) =>
        workflow_runs.some(
          ({ id, created_at, run_attempt }) =>
            created_at.startsWith(month) &&
            run_attempt === 1 &&
            notes.includes(`https://github.com/${repository}/actions/runs/${id}.`),
        ),
      ),
      `Missing first-attempt successful scheduled run for ${month}.`,
    );
    const card = await download(`assets/cutoff/${month}.svg`);
    assert.match(card, /^<svg\b[^>]*width="1200"[^>]*height="630"/u);
    assert.match(card, /<title\b[^>]*>[^<]+<\/title>/u);
    assert.equal(sha256(card), sha256(await readFile(join(site, "assets/cutoff", `${month}.svg`))));
    const dir = await mkdtemp(join(tmpdir(), "ebb-cutoff-public-"));
    try {
      execFileSync("gh", ["release", "download", release, "--repo", repository, "--dir", dir], { stdio: "inherit" });
      execFileSync(
        process.execPath,
        [
          "--experimental-strip-types",
          "evals/cutoff/sign-assets.ts",
          "verify",
          dir,
          `https://github.com/${repository}/.github/workflows/cutoff-record.yml@refs/heads/main`,
        ],
        { stdio: "inherit" },
      );

      const method = JSON.parse(await readFile(join(dir, "cutoff-method.json"), "utf8")) as CutoffMethod;
      const assets = await readdir(dir);
      assert.deepEqual(
        assets.filter((name) => !name.endsWith(".sigstore.json")).sort(),
        assets
          .filter((name) => name.endsWith(".sigstore.json"))
          .map((name) => name.slice(0, -".sigstore.json".length))
          .sort(),
      );
      const readSet = async (name: "monthly" | "control") => ({
        questions: await readQuestions(join(dir, `cutoff-questions-${name}.json`)),
        recordings: await Promise.all(
          assets
            .filter((asset) => asset.startsWith(`cutoff-raw-${name}-`) && asset.endsWith(".json"))
            .map(async (asset) => {
              const bytes = await readFile(join(dir, asset));
              return { run: JSON.parse(bytes.toString()) as RecordedRun, asset, sha256: sha256(bytes) };
            }),
        ),
      });
      const [monthly, control] = await Promise.all([readSet("monthly"), readSet("control")]);
      const recomputed = measureCutoffMonth(
        method,
        { monthly, control },
        `https://github.com/${repository}/releases/tag/${release}`,
      );
      assert.deepEqual(
        recomputed,
        history.find((entry) => entry.month === month),
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
});
