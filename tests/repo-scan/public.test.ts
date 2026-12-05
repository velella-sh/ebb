import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { decodeEntities, stripHtml } from "../../tools/importers/html.js";

const day = process.env.EBB_REPO_SCAN_PUBLIC_DAY;
const repo = "velella-sh/ebb";
const root = "https://velella.sh/ebb";

function text(value: string) {
  return decodeEntities(stripHtml(value)).replace(/\s+/gu, " ").trim();
}

test("reads report text without reinterpreting escaped markup", () => {
  assert.equal(
    text("<p>Seed <code>ebb-repo-scan</code> and &amp;lt;literal&amp;gt;</p>"),
    "Seed ebb-repo-scan and &lt;literal&gt;",
  );
});

test("the public repository lifecycle report matches the signed release and independent replay", {
  skip: !day,
}, async () => {
  assert.match(day!, /^\d{4}-\d{2}-\d{2}$/u);
  const replay = process.env.EBB_REPO_SCAN_REPLAY;
  const workflowRef = process.env.EBB_REPO_SCAN_WORKFLOW_REF;
  assert.ok(replay, "Set EBB_REPO_SCAN_REPLAY to the clean replay artifact directory");
  assert.ok(workflowRef?.startsWith(`${repo}/.github/workflows/repo-scan.yml@refs/heads/`));

  const work = mkdtempSync(join(tmpdir(), "ebb-repo-scan-public-"));
  try {
    const tag = `repo-scan-${day}`;
    const raw = [
      "repos.json",
      "search.json",
      "syft.lock.json",
      "results.jsonl",
      "sample.json",
      "summary.json",
      "reviews.json",
    ];
    execFileSync("gh", ["release", "download", tag, "--repo", repo, "--dir", work]);
    for (const file of [...raw, "SHA256SUMS"]) {
      execFileSync(
        "cosign",
        [
          "verify-blob",
          "--bundle",
          `${file}.sigstore.json`,
          "--certificate-identity",
          `https://github.com/${workflowRef}`,
          "--certificate-oidc-issuer",
          "https://token.actions.githubusercontent.com",
          file,
        ],
        { cwd: work },
      );
    }
    execFileSync("shasum", ["-a", "256", "-c", "SHA256SUMS"], { cwd: work });

    const generated = join(work, "generated");
    execFileSync(process.execPath, [
      "dist/tools/repo-scan/report.js",
      join(work, "results.jsonl"),
      join(work, "syft.lock.json"),
      generated,
      day!,
      join(work, "reviews.json"),
    ]);
    for (const name of ["sample.json", "summary.json"]) {
      assert.deepEqual(readFileSync(join(work, name)), readFileSync(join(generated, name)), `Generated ${name}`);
      assert.deepEqual(readFileSync(join(work, name)), readFileSync(join(replay, name)), `Replayed ${name}`);
    }
    assert.deepEqual(readFileSync(join(work, "results.jsonl")), readFileSync(join(replay, "results.jsonl")));

    const markdown = readFileSync(join(generated, "repo-scan-report.md"), "utf8");
    const response = await fetch(`${root}/repo-scan-report/`, { signal: AbortSignal.timeout(30_000) });
    assert.ok(response.ok, `Public report returned ${response.status}`);
    const html = await response.text();
    const links = new Set([...html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/gu)].map(([, href]) => decodeEntities(href!)));
    assert.ok(links.has(`https://github.com/${repo}/releases/tag/${tag}`));
    const category = /^(docker|go|jvm|npm|pypi)$/u;
    const comparableCells = (cells: string[]) => cells.slice(0, /^\d+$/u.test(cells[1]!) ? 4 : 3);
    const tableRows = [...html.matchAll(/<tr>([\s\S]*?)<\/tr>/gu)]
      .map(([, row]) => [...row!.matchAll(/<td(?:\s[^>]*)?>([\s\S]*?)<\/td>/gu)].map(([, cell]) => text(cell!)))
      .filter((cells) => cells[0] && category.test(cells[0]));
    const expectedRows = markdown
      .split("\n")
      .filter((line) => line.startsWith("| "))
      .map((line) => line.split("|").slice(1, -1))
      .map((cells) => cells.map((cell) => cell.trim().replaceAll("`", "")))
      .filter((cells) => cells[0] && category.test(cells[0]));
    assert.deepEqual(tableRows.map(comparableCells), expectedRows.map(comparableCells));
    for (const line of markdown.split("\n").filter((line) => /^\| (docker|go|jvm|npm|pypi) \|/u.test(line))) {
      for (const [, url] of line.matchAll(/\(<([^>]+)>\)/gu)) {
        assert.ok(links.has(url!), `Missing evidence link ${url}`);
      }
    }
    const audit = markdown.split("\n").find((line) => line.startsWith("The audit sampled 30 findings"));
    assert.ok(audit && text(html).includes(audit.replaceAll("`", "")));
  } finally {
    rmSync(work, { force: true, recursive: true });
  }
});
