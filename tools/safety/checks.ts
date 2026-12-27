import { spawnSync } from "node:child_process";
import { appendFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { runChangedRules } from "../rules/changed-rules.js";
import { checkAccuracy } from "./accuracy.js";
import { checkCanary } from "./canary.js";
import { changedFiles, git } from "./git.js";
import { replaySnapshot, softwareSnapshot } from "./release-replay.js";
import { restoredBase } from "./revert.js";

// First supported safety-net baseline. Earlier registry changes were reviewed before these gates existed.
const adoptionBase = "6ef1234c";

export async function runSafetyChecks(
  base: string,
  accuracyBase: string,
  summaryPath?: string,
  bridge = false,
  release = false,
) {
  const head = git(["rev-parse", "HEAD"]).trim();
  const rollbackBase = restoredBase(base, head);
  const day = git(["show", "-s", "--format=%cs", head]).trim();
  const replayed = !bridge || (await replaySnapshot(base, day, summaryPath));
  const gates = await runChangedRules({
    ...(rollbackBase ? {} : { base: bridge ? softwareSnapshot : base }),
    ...(summaryPath ? { summaryPath } : {}),
    ...(release ? { releaseDay: day } : {}),
  });
  const accuracy = await checkAccuracy(rollbackBase ?? accuracyBase, summaryPath);
  const canary = await checkCanary(rollbackBase ?? base, day, summaryPath, bridge, release);
  return { gates: replayed && gates.passed, accuracy: accuracy.passed, canary };
}

async function main() {
  const [mode, ref, check] = process.argv.slice(2);
  if (!ref || !["pr", "push", "release", "candidate"].includes(mode ?? ""))
    throw new Error("Usage: checks <pr|push|release|candidate> <base>");
  if (check && !["gates", "accuracy", "canary"].includes(check)) throw new Error("Unknown safety check.");
  const head = git(["rev-parse", "HEAD"]).trim();
  const previous = git(["rev-parse", "--verify", `${ref}^{commit}`]).trim();
  const base =
    mode === "release" && spawnSync("git", ["merge-base", "--is-ancestor", adoptionBase, previous]).status === 1
      ? adoptionBase
      : previous;
  if (mode !== "pr" || changedFiles(ref, head).some((path) => path.startsWith("registry/"))) {
    const summary = process.env.GITHUB_STEP_SUMMARY;
    const rollback = restoredBase(base, head);
    const day = git(["show", "-s", "--format=%cs", head]).trim();
    // These modes diff against the last data release, which can be many gate and vector versions back.
    const release = mode === "release" || mode === "candidate";
    const result =
      check === "gates"
        ? {
            gates: (
              await runChangedRules({
                ...(rollback ? {} : { base }),
                ...(summary ? { summaryPath: summary } : {}),
                ...(release ? { releaseDay: day } : {}),
              })
            ).passed,
          }
        : check === "accuracy"
          ? { accuracy: (await checkAccuracy(rollback ?? base, summary)).passed }
          : check === "canary"
            ? { canary: await checkCanary(rollback ?? base, day, summary, false, release) }
            : await runSafetyChecks(
                base,
                release ? "HEAD" : ref,
                summary,
                mode === "release" &&
                  base === adoptionBase &&
                  spawnSync("git", ["merge-base", "--is-ancestor", softwareSnapshot, head]).status === 0,
                release,
              );
    const message = `Data safety checks: ${JSON.stringify(result)}\n`;
    process.stdout.write(message);
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, message);
    if (!Object.values(result).every(Boolean)) process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch (error) {
    console.error(error);
    process.exitCode = 2;
  }
}
