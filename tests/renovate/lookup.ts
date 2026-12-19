import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const runner = resolve(process.env.EBB_RENOVATE_RUNNER ?? "tests/renovate/runner");
const feedRoot = resolve("dist/site/api/v1/renovate");
const preset = JSON.parse(await readFile("renovate/eol.json", "utf8")) as RenovateConfig;
export const runLookup = process.env.RENOVATE_E2E === "1";

interface RenovateConfig {
  description?: string;
  customDatasources: { ebb: { defaultRegistryUrlTemplate: string; format: string } };
  packageRules: readonly object[];
}

interface FeedRelease {
  version: string;
  isDeprecated: boolean;
}

type Fixture = "nvm" | "pyenv" | "docker" | "github-actions";

interface LookupDependency {
  depName: string;
  currentValue: string;
  currentVersion?: string;
  skipReason?: string;
  updates?: { newVersion: string; updateType: string }[];
}

interface LookupLog {
  msg?: string;
  config?: Record<string, { packageFile: string; deps: LookupDependency[] }[]>;
}

export async function exampleConfig(): Promise<RenovateConfig> {
  const markdown = await readFile("renovate/upstream/custom-datasource-example.md", "utf8");
  const block = /^```json\n([\s\S]+?)^```$/m.exec(markdown)?.[1];
  assert.ok(block, "upstream example has a JSON block");
  return JSON.parse(block) as RenovateConfig;
}

function renovate(command: "renovate" | "config-validator", args: string[], cwd: string) {
  return exec(process.execPath, [join(runner, "node_modules/renovate/dist", `${command}.js`), ...args], {
    cwd,
    env: {
      PATH: process.env.PATH,
      HOME: cwd,
      RENOVATE_BASE_DIR: join(cwd, "renovate-work"),
      LOG_LEVEL: "debug",
      LOG_FORMAT: "json",
      CI: "true",
    },
    maxBuffer: 8 * 1024 * 1024,
    timeout: 45_000,
  });
}

export async function validateConfig(config: RenovateConfig): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), "ebb-renovate-config-"));
  try {
    await writeFile(join(directory, "renovate.json"), JSON.stringify(config));
    await renovate("config-validator", ["--strict", "renovate.json"], directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function lookup(fixture: Fixture, config: RenovateConfig = preset, emptyFeed = false) {
  const directory = await mkdtemp(join(tmpdir(), "ebb-renovate-fixture-"));
  const path = fixture === "pyenv" || fixture === "docker" ? "generic/python.json" : "generic/nodejs.json";
  const content = emptyFeed ? '{"releases":[]}' : await readFile(join(feedRoot, path), "utf8");
  const { releases } = JSON.parse(content) as { releases: FeedRelease[] };
  const hits: string[] = [];
  const server = createServer((request, response) => {
    if (request.url === `/${path}`) {
      hits.push(path);
      response.writeHead(200, { "Content-Type": "application/json" }).end(content);
    } else {
      response.writeHead(404).end();
    }
  });
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    await cp(resolve("tests/renovate/fixtures", fixture), directory, { recursive: true });
    // Exercise Renovate's tag-only lookup in the temporary, never-built project.
    // A digest would require a registry lookup outside the local lifecycle feed.
    if (fixture === "docker") {
      const file = join(directory, "Dockerfile");
      await writeFile(file, (await readFile(file, "utf8")).replace(/@sha256:[a-f0-9]{64}(?=\s*$)/, ""));
    }
    const runtimeInput = fixture === "github-actions";
    await writeFile(
      join(directory, "renovate.json"),
      JSON.stringify({
        ...config,
        customDatasources: {
          ebb: {
            ...config.customDatasources.ebb,
            defaultRegistryUrlTemplate: `http://127.0.0.1:${address.port}/{{packageName}}.json`,
          },
        },
        ...(runtimeInput && {
          ignoreDeps: ["actions/setup-node"],
          customManagers: [
            {
              customType: "regex",
              managerFilePatterns: ["/\\.github\\/workflows\\/.*\\.yml$/"],
              matchStrings: ["node-version:\\s*[\"']?(?<currentValue>[0-9.x]+)"],
              depNameTemplate: "node",
              datasourceTemplate: "node-version",
            },
          ],
        }),
      }),
    );
    await exec("git", ["init", "-b", "main"], { cwd: directory });
    await exec("git", ["add", "."], { cwd: directory });
    await exec("git", ["-c", "user.name=Ebb test", "-c", "user.email=test@velella.sh", "commit", "-m", "Add fixture"], {
      cwd: directory,
    });
    const { stdout } = await renovate("renovate", ["--platform=local", "--dry-run=lookup"], directory);
    const logs = stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as LookupLog);
    const report = logs.find((line) => line.msg === "packageFiles with updates")?.config;
    assert.ok(report, stdout);
    assert.ok(hits.length > 0, `Renovate did not read the built ${path} feed`);
    return Object.entries(report).flatMap(([manager, files]) =>
      files.flatMap((file) =>
        file.deps.map((dep) => ({
          manager,
          file: file.packageFile,
          dependency: dep.depName,
          currentValue: dep.currentValue,
          currentVersion: dep.currentVersion ?? null,
          isDeprecated: releases.find((release) => release.version === dep.currentVersion)?.isDeprecated ?? null,
          proposed: (dep.updates ?? []).map(({ newVersion, updateType }) => ({ newVersion, updateType })),
          skipReason: dep.skipReason ?? null,
        })),
      ),
    );
  } finally {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
    await rm(directory, { recursive: true, force: true });
  }
}
