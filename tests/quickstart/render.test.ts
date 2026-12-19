import assert from "node:assert/strict";
import { after, before, test, describe } from "node:test";
import { checkBudget, recordingSvg, render, summarize, QUICKSTART_PURL } from "../../tools/bench/quickstart-time.js";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const timing = [1000, 900, 1100, 1200, 800];
const report = {
  date: "2026-12-05",
  packageVersion: "0.2.1",
  runUrl: "https://github.com/velella-sh/ebb/actions/runs/1",
  recording: "/ebb/demo/terminal.svg",
  runners: [
    {
      os: "linux" as const,
      architecture: "x64",
      nodeVersion: "v22.23.5",
      packageVersion: "0.2.1",
      samples: { fetchAndExtract: timing, startup: timing, coldCheck: timing },
    },
  ],
};

test("the generated docs show median, range, date, exact npm version, and evidence", () => {
  assert.deepEqual(summarize(timing), { medianMs: 1000, minMs: 800, maxMs: 1200 });
  assert.equal(
    render(report),
    [
      "Cold-start measurements for Ebb `0.2.1` on 2026-12-05. Each runner used five fresh npm caches. [CI run](https://github.com/velella-sh/ebb/actions/runs/1)",
      "",
      "| Runner | Node | Median (ms) | Range (ms) |",
      "| --- | --- | ---: | ---: |",
      "| linux x64 | v22.23.5 | 1000 | 800–1200 |",
      "",
      "![Recorded Ebb quickstart](/ebb/demo/terminal.svg)",
    ].join("\n"),
  );
  assert.match(render({ ...report, candidate: true }), /Ebb `0\.2\.1` candidate on 2026-12-05/u);
  checkBudget(report, { linux: 1000 });
  assert.throws(() => checkBudget(report, { linux: 999 }), /median 1000 ms exceeds budget 999 ms/u);
});

test("the recording takes the last complete screen and escapes transcript characters", () => {
  const command = "npx -y --package ./ebb-release.tgz ebb check pkg:npm/request@2.88.2";
  const svg = recordingSvg(
    [
      "user@machine /tmp/private",
      `$ ${command}`,
      "─────────────────",
      `$ ${command}`,
      "  Rule: npm.package.request.deprecated <checked>",
      "Data: bundled (0.2.1), 1d old (reviewed 2026-12-04)",
      "$ ",
    ].join("\n"),
  );
  assert.equal(svg.split(command).length, 2);
  assert.match(svg, /&lt;checked&gt;/u);
  assert.match(svg, /\.window-bg/u);
  assert.match(svg, /terminal — ebb demo/u);
  assert.doesNotMatch(svg, /user@machine|\/tmp\/private|──/u);
  assert.throws(() => recordingSvg(`$ ${command}\n`), /did not record the lifecycle verdict/u);
});

describe("quickstart time scenarios", () => {
  const script = resolve("dist/tools/bench/quickstart-time.js");

  // npm-cli.js and npx-cli.js stand-ins: no registry, no network, only the files the tool inspects afterwards.
  const fakeNpm = `
const fs = require("fs");
const path = require("path");
const args = process.argv.slice(2);
if (process.env.FAKE_NPM_FAIL && args[0] === process.env.FAKE_NPM_FAIL) {
  console.error("npm broke");
  process.exit(3);
}
if (args[0] === "install") {
  const dir = path.join(process.cwd(), "node_modules", "@velella", "ebb", "dist", "src");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "bin.js"), 'console.log("ebb " + (process.env.FAKE_BIN_VERSION || "1.2.3"));');
}
`;
  const fakeNpx = `
console.log("  Rule: npm.package.request.deprecated");
process.exit(Number(process.env.FAKE_NPX_EXIT ?? 1));
`;

  let fakes: string;
  let work: string;

  before(async () => {
    fakes = await mkdtemp(join(tmpdir(), "ebb-fake-npm-"));
    work = await mkdtemp(join(tmpdir(), "ebb-quickstart-work-"));
    await writeFile(join(fakes, "npm-cli.js"), fakeNpm);
    await writeFile(join(fakes, "npx-cli.js"), fakeNpx);
    await chmod(join(fakes, "npm-cli.js"), 0o755);
  });

  after(async () => {
    await rm(fakes, { recursive: true, force: true });
    await rm(work, { recursive: true, force: true });
  });

  function cli(args: string[], env: Record<string, string> = {}, cwd = work) {
    return spawnSync(process.execPath, [script, ...args], {
      cwd,
      encoding: "utf8",
      env: { ...process.env, npm_execpath: join(fakes, "npm-cli.js"), ...env },
    });
  }
  const runner = (os: string, version = "1.2.3") => ({
    os,
    architecture: "x64",
    nodeVersion: "v22.0.0",
    packageVersion: version,
    samples: { fetchAndExtract: timing, startup: timing, coldCheck: timing },
  });

  test("summarize and checkBudget reject malformed measurements", () => {
    assert.throws(() => summarize([1, 2, 3]), /five positive/);
    assert.throws(() => summarize([1, 2, 3, 4, Number.NaN]), /five positive/);
    assert.throws(() => summarize([1, 2, 3, 4, 0]), /five positive/);
    const report = { date: "d", packageVersion: "1.2.3", runUrl: "u", runners: [runner("linux")] } as never;
    assert.throws(() => checkBudget(report, {}), /\(unset\)/);
    assert.throws(() => checkBudget(report, { linux: Number.NaN }), /exceeds budget/);
    assert.throws(() => checkBudget(report, { linux: -1 }), /exceeds budget/);
  });

  test("render orders runners and omits the recording when there is none", () => {
    const text = render({
      date: "2026-12-05",
      packageVersion: "1.2.3",
      runUrl: "u",
      runners: [runner("win32"), runner("darwin")],
    } as never);
    assert.ok(text.indexOf("darwin") < text.indexOf("win32"));
    assert.doesNotMatch(text, /Recorded Ebb quickstart/);
  });

  test("recordingSvg styles errors, rules, replacements and notes, and demands the command", () => {
    const command = `npx -y ebb check ${QUICKSTART_PURL}`;
    const svg = recordingSvg(
      [
        `\u001b[32m$ ${command}\u001b[0m\r`,
        "✖ request is deprecated & unsafe",
        "  Rule: npm.package.request.deprecated (high)",
        "  Replacement: fetch <native>",
        "    - step one",
        "plain line",
        "Data: bundled (1.0.0), fresh",
      ].join("\n"),
    );
    for (const expected of [
      /class="err"/,
      /class="rule"/,
      /class="rec"/,
      /class="muted"/,
      /&amp; unsafe/,
      /&lt;native&gt;/,
    ])
      assert.match(svg, expected);
    assert.throws(() => recordingSvg("nothing here"), /did not record the quickstart command/);
  });

  test("collect measures a package through npm and writes the samples", async () => {
    const out = join(work, "collected.json");
    const result = cli(["collect", "--version", "1.2.3", "--out", out]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Run 5 cold check/);
    const data = JSON.parse(await readFile(out, "utf8")) as {
      packageVersion: string;
      samples: { coldCheck: number[] };
    };
    assert.equal(data.packageVersion, "1.2.3");
    assert.equal(data.samples.coldCheck.length, 5);

    const tarball = cli(["collect", "--version", "1.2.3", "--tarball", "x.tgz", "--out", out]);
    assert.equal(tarball.status, 0, tarball.stderr);
  });

  test("collect fails for a bad version, a broken npm, a wrong bin or a passing check", () => {
    const out = join(work, "never.json");
    assert.match(cli(["collect", "--version", "latest", "--out", out]).stderr, /exact npm package version/);
    const broken = cli(["collect", "--version", "1.2.3", "--out", out], { FAKE_NPM_FAIL: "cache" });
    assert.notEqual(broken.status, 0);
    assert.match(broken.stderr, /npm cache add exited 3/);
    const install = cli(["collect", "--version", "1.2.3", "--out", out], { FAKE_NPM_FAIL: "install" });
    assert.match(install.stderr, /npm install --offline exited 3/);
    const wrong = cli(["collect", "--version", "1.2.3", "--out", out], { FAKE_BIN_VERSION: "9.9.9" });
    assert.match(wrong.stderr, /did not report Ebb 1\.2\.3/);
    const passing = cli(["collect", "--version", "1.2.3", "--out", out], { FAKE_NPX_EXIT: "0" });
    assert.match(passing.stderr, /npx ebb check exited 0/);
  });

  test("report merges three runners, enforces the budget and writes a summary", async () => {
    const folder = join(work, "runners");
    await mkdir(folder);
    for (const os of ["linux", "darwin", "win32"])
      await writeFile(join(folder, `${os}.json`), JSON.stringify(runner(os)));
    await writeFile(join(folder, "notes.txt"), "ignored");
    const out = join(work, "nested", "report.json");
    const args = ["report", folder, "--version", "1.2.3", "--date", "2026-12-05", "--run", "https://ci.example.com/1"];
    const budget = join(work, "budget.json");
    await writeFile(budget, JSON.stringify({ linux: 5000, darwin: 5000, win32: 5000 }));
    const ok = cli([...args, "--out", out, "--budget", budget, "--candidate", "--recording", "/demo.svg"]);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /linux coldCheck: 1000 ms median/);
    const written = JSON.parse(await readFile(out, "utf8")) as {
      candidate: boolean;
      recording: string;
      runners: unknown[];
    };
    assert.equal(written.candidate, true);
    assert.equal(written.recording, "/demo.svg");
    assert.equal(written.runners.length, 3);

    await writeFile(budget, JSON.stringify({ linux: 1, darwin: 1, win32: 1 }));
    assert.match(cli([...args, "--out", out, "--budget", budget]).stderr, /exceeds budget/);
    assert.match(
      cli(["report", folder, "--version", "9.9.9", "--date", "d", "--run", "r", "--out", out]).stderr,
      /exactly one runner each/,
    );
  });

  test("recording and render rewrite their targets from the working directory", async () => {
    const cwd = await mkdtemp(join(work, "docs-"));
    await mkdir(join(cwd, "docs", "demo"), { recursive: true });
    const command = `npx -y ebb check ${QUICKSTART_PURL}`;
    await writeFile(
      join(cwd, "docs", "demo", "terminal.txt"),
      `$ ${command}\n  Rule: npm.package.request.deprecated\nData: bundled (1.0.0)\n`,
    );
    const svgPath = join(cwd, "terminal.svg");
    const recorded = cli(["recording", "--out", svgPath], {}, cwd);
    assert.equal(recorded.status, 0, recorded.stderr);
    assert.match(await readFile(svgPath, "utf8"), /<svg /);

    const reportPath = join(cwd, "report.json");
    await writeFile(
      reportPath,
      JSON.stringify({ date: "2026-12-05", packageVersion: "1.2.3", runUrl: "u", runners: [runner("linux")] }),
    );
    const markers = "before\n<!-- quickstart-time -->\nold\n<!-- /quickstart-time -->\nafter\n";
    await writeFile(join(cwd, "docs", "QUICKSTART.md"), markers);
    await writeFile(join(cwd, "docs", "benchmarks.md"), markers);
    assert.equal(cli(["render", reportPath], {}, cwd).status, 0);
    const text = await readFile(join(cwd, "docs", "QUICKSTART.md"), "utf8");
    assert.match(text, /Cold-start measurements for Ebb `1\.2\.3`/);
    assert.match(text, /^before\n/);

    await writeFile(join(cwd, "docs", "benchmarks.md"), "no markers");
    assert.match(
      cli(["render", reportPath], {}, cwd).stderr,
      /Missing quickstart timing markers in docs\/benchmarks\.md/,
    );
  });

  test("unknown commands explain what is expected", () => {
    assert.match(cli(["bogus"]).stderr, /Expected collect, report, recording, or render/);
  });
});
