import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { capture, check, run, succeeds } from "../process/exec.ts";

const { HF_DATASET: dataset = "", VERSION: version = "", HF_TOKEN: token, RUNNER_TEMP: temp } = process.env;
check(/^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/u.test(dataset) && !dataset.includes(".."), "Invalid HF_DATASET.");
check(/^\d{4}\.\d{2}\.\d{2}(\.[1-9]\d*)?$/u.test(version), "Invalid VERSION.");
check(token, "Configure a fine-grained Hugging Face write token before enabling the mirror.");
check(temp, "RUNNER_TEMP is required.");

const assets = join(temp, "dataset");
const repo = join(temp, "hf");
const askpass = join(temp, "hf-askpass");
const snapshot = `snapshots/${version}`;
const origin = `https://huggingface.co/datasets/${dataset}`;
const files = readdirSync(assets).filter((name) => !name.startsWith("."));

// The public repository must already exist and have a main branch.
run("git", ["clone", "--branch", "main", "--single-branch", origin, repo]);
if (existsSync(join(repo, snapshot))) {
  run("diff", ["-qr", assets, join(repo, snapshot)]);
} else {
  mkdirSync(join(repo, snapshot), { recursive: true });
  for (const name of files) copyFileSync(join(assets, name), join(repo, snapshot, name));
}

// A rerun of an older release can fill in its immutable path without changing the viewer.
const readme = join(repo, "README.md");
const current = existsSync(readme)
  ? /^ {4}path: snapshots\/([0-9.]+)\/rules\.jsonl$/mu.exec(readFileSync(readme, "utf8"))?.[1]
  : undefined;
if (!current || current.localeCompare(version, "en", { numeric: true }) <= 0) {
  const config = (name: string) =>
    `- config_name: ${name}\n${name === "rules" ? "  default: true\n" : ""}  data_files:\n  - split: train\n    path: ${snapshot}/${name}.jsonl\n`;
  const predictions = existsSync(join(assets, "predictions.jsonl")) ? config("predictions") : "";
  // The dataset documentation without its own front matter.
  const docs = readFileSync("docs/dataset.md", "utf8").replace(/^[^\n]*\n[\s\S]*?^---\n/mu, "");
  writeFileSync(
    readme,
    `---\nlicense: cc-by-4.0\nconfigs:\n${config("rules")}${predictions}---\n\n# Ebb lifecycle dataset\n\nData version: \`${version}\`\n\n[Source release](https://github.com/velella-sh/ebb/releases/tag/data-v${version}) · [Snapshot files](${snapshot})\n`,
  );
  appendFileSync(readme, docs);
}

run("git", ["-C", repo, "add", "--", snapshot, "README.md"]);
if (!succeeds("git", ["-C", repo, "diff", "--cached", "--quiet"])) {
  run("git", [
    "-C",
    repo,
    "-c",
    "user.name=Ebb data release",
    "-c",
    "user.email=41898282+github-actions[bot]@users.noreply.github.com",
    "commit",
    "-m",
    `Mirror Ebb lifecycle dataset ${version}`,
  ]);
  // The repository namespace may be an organization. Git authenticates as the token owner.
  const who = capture(
    "curl",
    ["--fail", "--silent", "--show-error", "--header", "@-", "https://huggingface.co/api/whoami-v2"],
    {
      input: `Authorization: Bearer ${token}\n`,
    },
  );
  const username = JSON.parse(who).name;
  check(typeof username === "string" && username.length > 0, "Hugging Face did not name the token owner.");
  writeFileSync(
    askpass,
    `#!/bin/sh\ncase "$1" in\n  Username*) printf '%s\\n' "$HF_USERNAME" ;;\n  Password*) printf '%s\\n' "$HF_TOKEN" ;;\n  *) exit 1 ;;\nesac\n`,
    { mode: 0o700 },
  );
  chmodSync(askpass, 0o700);
  try {
    run("git", ["-C", repo, "push", "origin", "HEAD:main"], {
      env: { ...process.env, HF_USERNAME: username, GIT_ASKPASS: askpass, GIT_TERMINAL_PROMPT: "0" },
    });
  } finally {
    rmSync(askpass, { force: true });
  }
}

// Confirm the exact checksummed content is visible to an anonymous reader.
const published = join(temp, "hf-public");
mkdirSync(published, { recursive: true });
const revision = `${origin}/resolve/${capture("git", ["-C", repo, "rev-parse", "HEAD"])}`;
const fetchFile = (url: string, name: string) =>
  run("curl", [
    "--fail",
    "--silent",
    "--show-error",
    "--location",
    "--retry",
    "3",
    url,
    "--output",
    join(published, name),
  ]);
const same = (a: string, b: string) => check(readFileSync(a).equals(readFileSync(b)), `${b} differs from the source.`);
fetchFile(`${revision}/README.md`, "README.md");
same(readme, join(published, "README.md"));
for (const name of files) fetchFile(`${revision}/${snapshot}/${name}`, name);
for (const name of ["DATASET-SHA256SUMS", "DATASET-SHA256SUMS.sigstore.json"])
  same(resolve(assets, name), join(published, name));
run("sha256sum", ["--check", "--strict", "DATASET-SHA256SUMS"], { cwd: published });
