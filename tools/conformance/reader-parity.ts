/** Run every rule case through the TypeScript, Python and Go readers and fail on any difference. */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../src/index.js";
import { createCanonicalAliases } from "../../src/purl-alias-data.js";

interface Case {
  purl: string;
  version: string;
}

const [python, go] = process.argv.slice(2);
if (!python || !go) throw new Error("Usage: reader-parity.js <python-with-velella-ebb> <go-reader-parity>");

const cases = readdirSync("cases")
  .filter((name) => name.endsWith(".json"))
  .flatMap((name) => (JSON.parse(readFileSync(`cases/${name}`, "utf8")) as { cases: Case[] }).cases);
const input = cases.map(({ purl, version }) => JSON.stringify({ purl, version })).join("\n") + "\n";

function answers(command: string, args: string[]): string[] {
  const run = spawnSync(command, args, { input, encoding: "utf8", maxBuffer: 1 << 26 });
  if (run.status !== 0) throw new Error(`${command} failed: ${run.error?.message ?? run.stderr}`);
  const lines = run.stdout.trimEnd().split("\n");
  if (lines.length !== cases.length) throw new Error(`${command} answered ${lines.length} of ${cases.length} cases`);
  return lines.map((line) => JSON.parse(line) as string);
}

// The reviewed pairs TypeScript resolves on its own; the other readers take them as data.
const aliases = join(mkdtempSync(join(tmpdir(), "ebb-parity-")), "aliases.json");
writeFileSync(aliases, JSON.stringify(Object.fromEntries(createCanonicalAliases())));
const pythonAnswers = answers(python, ["tools/conformance/reader-parity.py", "registry", aliases]);
const goAnswers = answers(go, ["registry", aliases]);
let differences = 0;
cases.forEach(({ purl, version }, index) => {
  let typescript: string;
  let unstated = false;
  try {
    const result = check(purl, version);
    typescript = result.status;
    unstated = result.reason === "support-not-stated";
  } catch (error) {
    typescript = `error: ${String(error)}`;
  }
  if (typescript === pythonAnswers[index] && typescript === goAnswers[index]) return;
  // Support statements live in the TypeScript library (decision 0015), so the other readers, which only
  // see the registry, find no rule where TypeScript reports that the vendor says nothing.
  const other = pythonAnswers[index];
  if (unstated && other === goAnswers[index] && (other === "ok" || other === "no-data")) return;
  differences++;
  console.error(`${purl}@${version}: typescript=${typescript} python=${pythonAnswers[index]} go=${goAnswers[index]}`);
});
console.log(`${cases.length} cases, ${differences} differences`);
process.exitCode = differences ? 1 : 0;
