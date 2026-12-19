import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import type { RegistryV2Rule as Rule } from "../../src/registry.js";

// This file also runs directly under Node on the base commit, without installing anything.
function git(...args: string[]) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
}
export function changes(path: string, before: string, after: string) {
  if (!/^registry\/(?:shards\/[a-z0-9-]+\/\d{2}-)?[a-z0-9-]+\.json$/.test(path)) throw Error("Outside registry");
  function parse(text: string) {
    const { rules, ...metadata } = JSON.parse(text);
    if (metadata.schemaVersion !== "ebb.registry.v2" || !Array.isArray(rules)) throw Error("Expected v2 registry");
    const byId = new Map<string, Rule>();
    for (const rule of rules) {
      if (typeof rule.id !== "string" || byId.has(rule.id)) throw Error("Invalid rule identity");
      byId.set(rule.id, rule);
    }
    return { metadata, byId };
  }
  const old = parse(before),
    next = parse(after);
  if (!isDeepStrictEqual(old.metadata, next.metadata)) throw Error("Registry metadata changed");
  return {
    path,
    after,
    size: old.byId.size,
    added: [...next.byId.values()].filter((r) => !old.byId.has(r.id)),
    changed: [...next.byId.values()].filter((r) => old.byId.has(r.id) && !isDeepStrictEqual(old.byId.get(r.id), r)),
    removed: [...old.byId.values()].filter((r) => !next.byId.has(r.id)),
  };
}

export function inspect(base: string, head: string) {
  const ancestor = git("merge-base", base, head).trim();
  const paths = git("diff", "--no-renames", "--name-only", "-z", ancestor, head, "--").split("\0").filter(Boolean);
  if (!paths.length || paths.some((path) => !/^registry\/(?:shards\/[a-z0-9-]+\/\d{2}-)?[a-z0-9-]+\.json$/.test(path)))
    throw Error("Not registry-only");
  return paths.map((path) => {
    for (const ref of [ancestor, head]) {
      if (!git("ls-tree", ref, "--", path).startsWith("100644 blob ")) throw Error("Expected regular registry files");
    }
    if (git("rev-parse", base + ":" + path) !== git("rev-parse", ancestor + ":" + path))
      throw Error("Update branch first");
    return changes(path, git("show", base + ":" + path), git("show", head + ":" + path));
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { pull_request: pr, number } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH!, "utf8"));
  git("fetch", "--no-tags", "origin", "refs/pull/" + number + "/head");
  if (git("rev-parse", "FETCH_HEAD").trim() !== pr.head.sha) throw Error("Stale head");
  try {
    const files = inspect("HEAD", pr.head.sha);
    writeFileSync("submission.json", JSON.stringify({ number, head: pr.head.sha, files }));
    appendFileSync(process.env.GITHUB_OUTPUT!, "eligible=true\n");
  } catch (error) {
    if (
      !(error instanceof Error) ||
      ![
        "Not registry-only",
        "Expected regular registry files",
        "Registry metadata changed",
        "Expected v2 registry",
        "Update branch first",
      ].includes(error.message)
    )
      throw error;
    appendFileSync(process.env.GITHUB_STEP_SUMMARY!, "Ineligible for automatic merge. " + error.message + ".\n");
  }
}
