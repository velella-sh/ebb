import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import type * as ActionMain from "../action/main.js";

const actionPath = pathToFileURL(resolve(process.cwd(), "action/main.js")).href;
const { runAction, formatAnnotation, formatSummary, shouldFail } = (await import(actionPath)) as typeof ActionMain;

function createMockIo() {
  let stdoutData = "";
  let stderrData = "";

  const stdout = {
    write(str: string) {
      stdoutData += str;
      return true;
    },
  };

  const stderr = {
    write(str: string) {
      stderrData += str;
      return true;
    },
  };

  return {
    io: { stdout, stderr },
    get stdout() {
      return stdoutData;
    },
    get stderr() {
      return stderrData;
    },
  };
}

describe("GitHub Action (action/main.js)", () => {
  it("computes shouldFail according to severity threshold", () => {
    assert.equal(shouldFail("ok", "deprecated"), false);
    assert.equal(shouldFail("scheduled", "deprecated"), false);
    assert.equal(shouldFail("scheduled", "scheduled"), true);
    assert.equal(shouldFail("deprecated", "deprecated"), true);
    assert.equal(shouldFail("deprecated", "unsupported"), false);
    assert.equal(shouldFail("deprecated", "none"), false);
  });

  it("formats GitHub Workflow annotations correctly", () => {
    const errAnnotation = formatAnnotation(
      "deprecated",
      "pkg:npm/request@2.88.2",
      "Rule: npm-request-deprecated. Replacement: pkg:npm/axios",
    );
    assert.equal(
      errAnnotation,
      "::error title=Ebb Lifecycle Finding::pkg:npm/request@2.88.2: deprecated - Rule: npm-request-deprecated. Replacement: pkg:npm/axios",
    );

    const warnAnnotation = formatAnnotation("scheduled", "pkg:generic/node@22.0.0", "Rule: node-22-eol.");
    assert.equal(
      warnAnnotation,
      "::warning title=Ebb Lifecycle Notice::pkg:generic/node@22.0.0: scheduled - Rule: node-22-eol.",
    );
  });

  it("fails with exit code 2 when neither purls nor file is provided", () => {
    const mock = createMockIo();
    const code = runAction({}, mock.io);
    assert.equal(code, 2);
    assert.ok(mock.stderr.includes("Either 'purls' or 'file' input must be provided"));
  });

  it("rejects a release or major tag that does not match the Action package", () => {
    for (const ref of ["v999.0.0", "v999"]) {
      const mock = createMockIo();
      assert.equal(runAction({ EBB_ACTION_REF: ref, INPUT_PURLS: "pkg:npm/request@2.88.2" }, mock.io), 2);
      assert.match(mock.stderr, /does not match @velella\/ebb@/);
    }
  });

  it("passes cleanly on supported packages and writes summary", () => {
    const summaryPath = resolve(tmpdir(), `summary-${Date.now()}-${Math.random().toString(36).slice(2)}.md`);
    const mock = createMockIo();
    const code = runAction(
      {
        INPUT_PURLS: "pkg:npm/axios@1.6.0\npkg:docker/library/node@24.0.0",
        INPUT_FAIL_ON: "deprecated",
        GITHUB_STEP_SUMMARY: summaryPath,
      },
      mock.io,
    );

    assert.equal(code, 0);
    assert.ok(mock.stdout.includes("Ebb Lifecycle Check Summary"));
    assert.ok(mock.stdout.includes("Total Checked"));

    const summaryContent = readFileSync(summaryPath, "utf8");
    assert.ok(summaryContent.includes("Ebb Lifecycle Check Summary"));
    unlinkSync(summaryPath);
  });

  it("detects deprecated packages, emits annotation, and fails on threshold", () => {
    const summaryPath = resolve(tmpdir(), `summary-${Date.now()}-${Math.random().toString(36).slice(2)}.md`);
    const mock = createMockIo();
    const code = runAction(
      {
        INPUT_PURLS: "pkg:npm/request@2.88.2",
        INPUT_FAIL_ON: "deprecated",
        GITHUB_STEP_SUMMARY: summaryPath,
      },
      mock.io,
    );

    assert.equal(code, 1);
    // Emits workflow annotation
    assert.ok(mock.stdout.includes("::error title=Ebb Lifecycle Finding::"));
    assert.ok(mock.stdout.includes("pkg:npm/request@2.88.2"));

    // Summary includes findings and no Offing remediation hint
    const summaryContent = readFileSync(summaryPath, "utf8");
    assert.equal(summaryContent.includes("Offing can fix this"), false);
    unlinkSync(summaryPath);
  });

  it("enriches an SBOM and writes a short summary without blocking on findings", (t) => {
    const root = mkdtempSync(resolve(tmpdir(), "ebb-sbom-action-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const summaryPath = resolve(root, "summary.md");
    const output = resolve(root, "enriched.json");
    const input = resolve("tests/fixtures/sbom/cyclonedx-1.6.json");
    const source = readFileSync(input, "utf8");
    const mock = createMockIo();
    const code = runAction({ INPUT_SBOM: input, INPUT_SBOM_OUTPUT: output, GITHUB_STEP_SUMMARY: summaryPath }, mock.io);
    assert.equal(code, 0, mock.stderr);
    assert.match(readFileSync(output, "utf8"), /ebb:lifecycle:ruleId/);
    assert.equal(readFileSync(input, "utf8"), source);
    const summary = readFileSync(summaryPath, "utf8");
    assert.match(summary, /Ebb SBOM enrichment/);
    assert.match(summary, /Components enriched: [1-9]/);
  });

  it("respects fail-on none for findings", () => {
    const mock = createMockIo();
    const code = runAction(
      {
        INPUT_PURLS: "pkg:npm/request@2.88.2",
        INPUT_FAIL_ON: "none",
      },
      mock.io,
    );

    // Code is 0 because fail-on is none
    assert.equal(code, 0);
    // Annotation is still emitted
    assert.ok(mock.stdout.includes("::error title=Ebb Lifecycle Finding::"));
  });

  it("disables remediation hint when INPUT_NO_HINT=true", () => {
    const summaryPath = resolve(tmpdir(), `summary-${Date.now()}-${Math.random().toString(36).slice(2)}.md`);
    const mock = createMockIo();
    runAction(
      {
        INPUT_PURLS: "pkg:npm/request@2.88.2",
        INPUT_NO_HINT: "true",
        GITHUB_STEP_SUMMARY: summaryPath,
      },
      mock.io,
    );

    const summaryContent = readFileSync(summaryPath, "utf8");
    assert.equal(summaryContent.includes("Offing can fix this"), false);
    unlinkSync(summaryPath);
  });
});

describe("GitHub Action summaries", () => {
  const summary = {
    total: 0,
    byStatus: { ok: 0, scheduled: 0, deprecated: 0, unsupported: 0, "end-of-life": 0, removed: 0 },
    byEvent: { scheduled: 0, deprecated: 0, unsupported: 0, "end-of-life": 0, removed: 0 },
    errors: 0,
  };

  it("writes the counts and empty state", () => {
    assert.equal(
      formatSummary({ results: [], summary }, []),
      [
        "### Ebb Lifecycle Check Summary",
        "",
        "| Status | Count |",
        "| --- | ---: |",
        "| **Total Checked** | 0 |",
        "| ok | 0 |",
        "| scheduled | 0 |",
        "| deprecated | 0 |",
        "| unsupported | 0 |",
        "| end-of-life | 0 |",
        "| removed | 0 |",
        "| error | 0 |",
        "",
        "No lifecycle findings.",
        "",
      ].join("\n"),
    );
  });

  it("renders a finding with evidence and replacement without breaking the table", () => {
    const text = formatSummary({ results: [], summary }, [
      {
        label: "team|component",
        status: "end-of-life",
        date: "2026-12-01",
        replacement: "next",
        ruleId: "example",
        sources: [{ url: "https://example.com/evidence" }],
      },
    ]);
    assert.match(
      text,
      /\| team&#124;component \| end-of-life \| 2026-12-01 \| next \| example \| \[Evidence\]\(<https:\/\/example\.com\/evidence>\) \|\n$/u,
    );
    assert.doesNotMatch(text, /<details>/u);
  });

  it("collapses 450 of 500 findings and bounds very large summaries", () => {
    const findings = Array.from({ length: 500 }, (_, i) => ({
      label: `component-${i}`,
      status: "deprecated",
      ruleId: "example",
    }));
    const text = formatSummary({ results: [], summary }, findings);
    assert.match(text, /\| component-49 .*\n\n<details>\n<summary>More findings \(450\)<\/summary>/u);
    assert.match(text, /\| component-499 .*\n\n<\/details>\n$/u);

    const long = findings.map((finding) => ({
      ...finding,
      label: "&".repeat(1000),
      replacement: "&".repeat(1000),
    }));
    const bounded = formatSummary({ results: [], summary }, long);
    assert.ok(Buffer.byteLength(bounded) < 1024 * 1024);
    assert.match(bounded, /findings omitted from this summary due to the size limit/u);
  });

  it("resolves mapped SHA-pinned entries from the canary SBOMs and explains unmapped ones", (t) => {
    const fixtures = JSON.parse(readFileSync("tests/action-canary/pinned-action-refs.json", "utf8")) as Array<{
      repository: string;
      components: unknown[];
    }>;
    assert.ok(fixtures.length > 0);
    const root = mkdtempSync(resolve(tmpdir(), "ebb-action-sha-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const path = resolve(root, "fixture.json");
    for (const fixture of fixtures) {
      const mock = createMockIo();
      writeFileSync(path, JSON.stringify({ bomFormat: "CycloneDX", components: fixture.components }));
      assert.equal(runAction({ INPUT_FILE: path, INPUT_FAIL_ON: "end-of-life" }, mock.io), 0, fixture.repository);
    }

    const unmappedMock = createMockIo();
    writeFileSync(
      path,
      JSON.stringify({
        bomFormat: "CycloneDX",
        components: [
          {
            type: "library",
            name: "actions/checkout",
            version: "0000000000000000000000000000000000000000",
            purl: "pkg:github/actions/checkout@0000000000000000000000000000000000000000",
          },
        ],
      }),
    );
    assert.equal(runAction({ INPUT_FILE: path, INPUT_FAIL_ON: "end-of-life" }, unmappedMock.io), 1);
    assert.match(unmappedMock.stdout, /Provide a verified release version for this pinned Action/u);
  });

  it("explains a missing SBOM and its remedy in the job summary", (t) => {
    const root = mkdtempSync(resolve(tmpdir(), "ebb-action-summary-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const summaryPath = resolve(root, "summary.md");
    const reportPath = resolve(root, "outputs.txt");
    const mock = createMockIo();
    assert.equal(
      runAction(
        { INPUT_FILE: resolve(root, "missing.cdx.json"), GITHUB_STEP_SUMMARY: summaryPath, GITHUB_OUTPUT: reportPath },
        mock.io,
      ),
      2,
    );
    const summary = readFileSync(summaryPath, "utf8");
    assert.match(
      summary,
      /Reading file.*Check the file path.*\[Error reference\]\(https:\/\/velella\.sh\/ebb\/errors\/#package-file-not-found\).*\[Usage\]/u,
    );
    const report = JSON.parse(readFileSync(reportPath, "utf8").slice("report=".length));
    assert.equal(report.exitCode, 2);
    assert.equal(report.summaryBytes, Buffer.byteLength(summary));
    assert.ok(report.cliMs > 0);
  });
});
