import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { parse } from "yaml";

const digest = /@sha256:[a-f0-9]{64}$/;

function checkInstalls(script: string, path: string): void {
  for (const line of script.replace(/\\\n\s*/g, " ").split("\n")) {
    if (line.trimStart().startsWith("#")) continue;
    if (/\bnpm\s+(?:install|i|add)\b/.test(line)) {
      // A lock-only operation installs nothing. Offline consumer tests install the exact local tarball.
      const localTarball = /--offline\b/.test(line) && /\s"\$[^"\n]+(?:\.tgz|\$(?:archive|tgz))"?/.test(line);
      assert.ok(line.includes("--package-lock-only") || localTarball, `${path}: ${line}`);
    }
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
    } else if (path.endsWith(".sh")) {
      checkInstalls(await readFile(path, "utf8"), path);
    } else if (path.endsWith("/Dockerfile")) {
      // This input models a tag-only lookup in Renovate. The test never builds or pulls it.
      if (path === "tests/renovate/fixtures/docker/Dockerfile") continue;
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
