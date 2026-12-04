import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { readSiteRelease } from "../../tools/site-data/release.js";
import { readSiteReleaseLog } from "../../tools/site-data/releases.js";
import { monthQuestions, readMethod } from "./method.js";
import { readQuestions } from "./questions.js";

async function main() {
  const { values } = parseArgs({
    options: {
      "as-of": { type: "string" },
      bundle: { type: "string" },
      signature: { type: "string" },
      version: { type: "string" },
      sha256: { type: "string" },
      "historical-verifier": { type: "string" },
      out: { type: "string" },
    },
  });
  const { "as-of": asOf, bundle: bundlePath, signature: signaturePath, version, sha256, out } = values;
  if (!(asOf && bundlePath && signaturePath && version && sha256 && out)) {
    throw new Error("Supply --as-of, --bundle, --signature, --version, --sha256 and --out.");
  }
  const input = { bundlePath, signaturePath, version, sha256, historicalVerifier: values["historical-verifier"] };
  const [control, rules, log] = await Promise.all([
    readQuestions("evals/cutoff/questions.json"), readSiteRelease(input), readSiteReleaseLog(input), readMethod(),
  ]);
  const result = monthQuestions(control, rules, { version, sha256, createdAt: log.at(-1)!.createdAt }, asOf);
  await writeFile(out, `${JSON.stringify(result, null, 2)}\n`, { flag: "wx" });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
