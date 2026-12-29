#!/usr/bin/env node

import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { verifyArtifactSignature } from "../../src/data-signature.js";
import { BUNDLED_ECOSYSTEMS } from "../../src/data/ecosystems.js";
import type { RegistryV2 } from "../../src/registry.js";
import { readDeclarationIndex } from "../importers/declared-index.js";
import { writeDeclarationDirectory } from "./declarations.js";
import { writeCutoffs } from "./cutoff.js";
import { generateSiteData } from "./generate.js";
import { imagePages } from "./images.js";
import { modelPages } from "./models.js";
import { writeSitePages } from "./pages.js";
import { readSiteRegistries } from "./release.js";
import { readSiteReleaseLog } from "./releases.js";
import { publicRuleRoutesSource } from "./routes.js";
import { validateSiteDataDir } from "./validate.js";

function getArg(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  return index >= 0 && index + 1 < argv.length ? argv[index + 1] : undefined;
}

export async function main(argv: string[]): Promise<void> {
  const root = resolve(getArg(argv, "--root") ?? process.cwd());
  const outDir = resolve(getArg(argv, "--out") ?? "dist/site-data");
  const baseUrl = getArg(argv, "--base-url");
  const dataVersion = getArg(argv, "--data-version");
  const updateLock = argv.includes("--update-lock");
  const bundlePath = getArg(argv, "--bundle");
  const signaturePath = getArg(argv, "--signature");
  const sha256 = getArg(argv, "--sha256");
  const historicalVerifier = getArg(argv, "--historical-verifier");
  const mizzenOut = getArg(argv, "--mizzen-out");
  const cutoffModule = getArg(argv, "--cutoff-module");
  const ruleRoutesOut = getArg(argv, "--rule-routes-out");
  const declarationIndex = getArg(argv, "--declaration-index");
  const asOf = getArg(argv, "--as-of");
  const lineIndex = getArg(argv, "--line-index");
  const shouldValidate = argv.includes("--validate") || bundlePath !== undefined;
  if (
    !bundlePath &&
    (signaturePath || sha256 || historicalVerifier || mizzenOut || cutoffModule || ruleRoutesOut || lineIndex)
  ) {
    throw new Error("Signed release options require --bundle.");
  }
  if (declarationIndex && !mizzenOut) throw new Error("--declaration-index requires signed Mizzen site records.");
  if (bundlePath && (!signaturePath || !sha256 || !dataVersion)) {
    throw new Error("Signed site data requires --signature, --sha256 and --data-version.");
  }
  const releaseInput =
    bundlePath && signaturePath && sha256 && dataVersion
      ? { bundlePath, signaturePath, version: dataVersion, sha256, historicalVerifier }
      : undefined;
  const registries = releaseInput ? await readSiteRegistries(releaseInput) : undefined;
  const rules = registries?.flatMap((registry) => registry.rules);
  const releaseLog = mizzenOut && releaseInput ? await readSiteReleaseLog(releaseInput) : undefined;

  const result = await generateSiteData({
    root,
    outDir,
    baseUrl,
    dataVersion,
    updateLock,
    rules,
    registries,
  });

  process.stderr.write(
    `Ebb Site Data generated at ${result.outDir}:\n` +
      `  Data Version: ${result.dataVersion}\n` +
      `  Components:   ${result.componentCount}\n` +
      `  Rules:        ${result.ruleCount}\n` +
      `  Lines:        ${result.lineCount}\n` +
      `  Ecosystems:   ${result.ecosystemCount}\n` +
      `  Files:        ${result.files.length}\n` +
      `  Total size:   ${result.totalBytes} bytes (${(result.totalGzipBytes / 1024).toFixed(1)} KB gzipped)\n`,
  );

  if (shouldValidate) {
    const valResult = await validateSiteDataDir(outDir, { root });
    process.stderr.write(`✅ Site data validated against schema (${valResult.checkedFiles} files checked).\n`);
  }
  if (rules) await writeCutoffs(root, join(outDir, "cutoff"), result.dataVersion, rules, cutoffModule);
  if (mizzenOut && rules && releaseLog) {
    // Package observations have their own provenance and do not change the signed rule set.
    const bundled = argv.includes("--package-maintenance")
      ? await Promise.all(
          BUNDLED_ECOSYSTEMS.map(
            async (name): Promise<RegistryV2> =>
              JSON.parse(await readFile(join(root, "registry", name + ".json"), "utf8")),
          ),
        )
      : undefined;
    const packageMaintenance = bundled && {
      version: JSON.parse(await readFile(join(root, "package.json"), "utf8")).version,
      observations: bundled.flatMap((r) => r.unmaintained ?? []),
      runtimeSupport: bundled.flatMap((r) => r.runtimeSupport ?? []),
    };
    await writeSitePages({
      packageMaintenance,
      from: outDir,
      out: mizzenOut,
      version: result.dataVersion,
      rules,
      registries,
      asOf,
      releaseLog,
    });
    const day = asOf ?? result.dataVersion.split(".").slice(0, 3).join("-");
    const images = imagePages(rules, result.dataVersion, day);
    await writeFile(join(mizzenOut, "images.json"), JSON.stringify(images, null, 2) + "\n");
    // Older signed snapshots predate model coverage. Identify the package data separately.
    const fallback = !registries?.some((registry) => registry.ecosystem === "ai-models") && packageMaintenance;
    const modelRules = fallback
      ? (JSON.parse(await readFile(join(root, "registry/ai-models.json"), "utf8")) as RegistryV2).rules
      : rules;
    const models = modelPages(modelRules, result.dataVersion, day, fallback ? fallback.version : undefined);
    await writeFile(join(mizzenOut, "ai-models.json"), JSON.stringify(models, null, 2) + "\n");
    const entries = declarationIndex ? await readDeclarationIndex(root, declarationIndex) : [];
    await writeDeclarationDirectory(mizzenOut, entries, result.dataVersion);
    // The time slider declares this file, so an empty one stands for a data version without an index.
    let lines: Uint8Array = new Uint8Array();
    if (lineIndex) {
      lines = await readFile(lineIndex);
      verifyArtifactSignature(lines, await readFile(`${lineIndex}.sigstore.json`));
    }
    await writeFile(join(mizzenOut, "lines.idx"), lines);
    // The X-ray page declares this file; deploy-site replaces it when a registry crawl is available.
    await writeFile(join(mizzenOut, "xray.bin"), "");
  }
  if (ruleRoutesOut) {
    const { records } = JSON.parse(await readFile(join(outDir, "rules.json"), "utf8")) as {
      records: Array<{ id: string; slug: string }>;
    };
    await writeFile(resolve(ruleRoutesOut), publicRuleRoutesSource(records, result.dataVersion));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((err: unknown) => {
    process.stderr.write(`${(err as Error).message}\n`);
    process.exit(1);
  });
}
