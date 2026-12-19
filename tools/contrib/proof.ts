import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { ledger } from "./author.js";
import { packRelease } from "../build/pack-minify.js";
import { readCases } from "../rules/rule-cases.js";

export async function packedMatch(ids: string[], tarball?: string) {
  const cases = [...(await readCases(".")).values()].flat();
  const example = cases.find((c) => !c.scope && c.rules.some((id) => ids.includes(id)));
  if (!example) throw Error("Missing matching package case");
  const directory = mkdtempSync(join(tmpdir(), "ebb-contrib-"));
  try {
    const filename = tarball ? basename(tarball) : packRelease({ destination: directory }).filename;
    execFileSync("tar", ["-xzf", tarball ?? join(directory, filename), "-C", directory]);
    const { check } = (await import(
      pathToFileURL(join(directory, "package/dist/src/index.js")).href
    )) as typeof import("../../src/index.js");
    const { purl, version } = example;
    const match = check(purl, version).matches.find((m) => ids.includes(m.ruleId));
    if (!match) throw Error("Packed check did not match the contribution");
    return { filename, purl, version, ruleId: match.ruleId };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export function contribution(
  kind: "first" | "issues",
  history = ledger(),
  proof = JSON.parse(readFileSync(`metrics/contrib/${kind}.json`, "utf8")),
) {
  const row = history.merged.find((r) => r.sha === proof.merge);
  const repo = "https://github.com/velella-sh/ebb";
  if (
    !row?.outside ||
    history.reverted.has(row.sha) ||
    !row.number ||
    !row.inspection ||
    !row.verification ||
    (kind === "first" ? row.issue : !row.issue || !row.product || proof.issue !== repo + "/issues/" + row.issue) ||
    proof.pull !== repo + "/pull/" + row.number ||
    proof.inspection !== repo + "/actions/runs/" + row.inspection ||
    proof.verification !== repo + "/actions/runs/" + row.verification ||
    !/^https:\/\/github\.com\/velella-sh\/ebb\/actions\/runs\/\d+$/.test(proof.packedRun) ||
    !row.ids.includes(proof.packed?.ruleId)
  )
    throw Error("Missing independent automatic merge evidence");
  return { pull: proof.pull as string, ruleId: proof.packed.ruleId as string };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const kind = process.argv[2];
  const tarball = process.env.EBB_TEST_TARBALL;
  if (!tarball || (kind !== "first" && kind !== "issues"))
    throw Error("Expected a contribution record and EBB_TEST_TARBALL");
  await packedMatch([contribution(kind).ruleId], tarball);
}
