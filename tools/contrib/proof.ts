import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { packRelease } from "../build/pack-minify.js";
import { readCases } from "../rules/rule-cases.js";

export async function packedMatch(ids: string[]) {
  const cases = [...(await readCases(".")).values()].flat();
  const example = cases.find((c) => !c.scope && c.rules.some((id) => ids.includes(id)));
  if (!example) throw Error("Missing matching package case");
  const directory = mkdtempSync(join(tmpdir(), "ebb-contrib-"));
  try {
    const { filename } = packRelease({ destination: directory });
    execFileSync("tar", ["-xzf", join(directory, filename), "-C", directory]);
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
