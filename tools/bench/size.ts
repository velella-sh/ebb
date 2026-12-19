import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

import { generateSiteData } from "../site-data/generate.js";
import { generateStaticApi } from "../static-api/generate.js";

import { type PackFile, packRegistryJson, packRelease } from "../build/pack-minify.js";
import { packagedRegistries, readSizeBudget, registryBytes, registryPackageBudgets } from "./size-budget.js";

export function groupSizes(files: readonly PackFile[]): Array<[string, number]> {
  const groups = new Map([
    ["dist/src/data", 0],
    ["other dist/src", 0],
    ["registry/*.json", 0],
    ["registry/tables", 0],
    ["schemas", 0],
    ["conformance", 0],
    ["other", 0],
  ]);
  for (const { path, size } of files) {
    const group = path.startsWith("dist/src/data/")
      ? "dist/src/data"
      : path.startsWith("dist/src/")
        ? "other dist/src"
        : /^registry\/[^/]+\.json$/u.test(path)
          ? "registry/*.json"
          : path.startsWith("registry/tables/")
            ? "registry/tables"
            : path.startsWith("schemas/")
              ? "schemas"
              : path.startsWith("conformance/")
                ? "conformance"
                : "other";
    groups.set(group, (groups.get(group) ?? 0) + size);
  }
  return [...groups].sort((a, b) => b[1] - a[1]);
}

export function packageBudgetErrors(
  sizes: { size: number; unpackedSize: number },
  budgets: { packed: number; unpacked: number },
): string[] {
  return [
    { label: "Packed", size: sizes.size, budget: budgets.packed },
    { label: "Unpacked", size: sizes.unpackedSize, budget: budgets.unpacked },
  ]
    .filter(({ size, budget }) => size > budget)
    .map(({ label, size, budget }) => `${label} size (${size} bytes) exceeds budget of ${budget} bytes`);
}

export const STATIC_API_BUDGETS = {
  indexGzip: 50 * 1024, // 50 KB
  searchGzip: 25 * 1024, // 25 KB
  allGzip: 250 * 1024, // 250 KB
};

export const SITE_DATA_BUDGET = 8 * 1024 * 1024; // 8 MB

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = (bytes / 1024).toFixed(1);
  return `${kb} KB (${bytes.toLocaleString()} bytes)`;
}

export async function measureSize(options?: { apiDir?: string; siteDataDir?: string }): Promise<{
  packedSize: number;
  unpackedSize: number;
  budget: number;
  unpackedBudget: number;
  topFiles: PackFile[];
  dataGzipSize: number;
  staticApi: {
    indexGzip: number;
    searchGzip: number;
    allGzip: number;
  };
  siteData: {
    totalBytes: number;
    budget: number;
    files: number;
  };
}> {
  const pkgJson = JSON.parse(readFileSync("package.json", "utf-8"));
  const config = readSizeBudget();
  // Validate fixed legacy budgets before staging, including lightweight consumer fixtures.
  registryPackageBudgets(config, new Map());
  const apiBudgets = {
    indexGzip: pkgJson.ebb?.staticApiBudgets?.indexGzip ?? STATIC_API_BUDGETS.indexGzip,
    searchGzip: pkgJson.ebb?.staticApiBudgets?.searchGzip ?? STATIC_API_BUDGETS.searchGzip,
    allGzip: pkgJson.ebb?.staticApiBudgets?.allGzip ?? STATIC_API_BUDGETS.allGzip,
  };

  const pack = packRelease();
  const registries = packagedRegistries(pack.files);
  const { packed: budget, unpacked: unpackedBudget, ruleErrors } = registryPackageBudgets(config, registries);
  for (const { file, rules, bytes, bytesPerRule } of registryBytes(pack.files, registries)) {
    console.log(`${file}: ${bytes} bytes / ${rules} rules (${bytesPerRule} bytes/rule including index)`);
  }

  // Top 10 largest files
  const topFiles = [...pack.files].sort((a, b) => b.size - a.size).slice(0, 10);

  const registryFiles = pack.files.filter(({ path }) => /^registry\/(?:tables\/)?[^/]+\.json$/u.test(path));
  const registryData = Buffer.concat(registryFiles.map(({ path }) => packRegistryJson(path, ".")));
  const dataGzipSize = registryData.length > 0 ? gzipSync(registryData).length : 0;

  console.log(`Package: ${pack.name}@${pack.version}`);
  console.log(`Packed size:   ${formatBytes(pack.size)}`);
  console.log(`Unpacked size: ${formatBytes(pack.unpackedSize)}`);
  console.log(`Packed budget: ${formatBytes(budget)}`);
  console.log(`Unpacked budget: ${formatBytes(unpackedBudget)}`);
  console.log(`Files: ${pack.entryCount}`);

  console.log("\nUnpacked size by group:");
  for (const [group, size] of groupSizes(pack.files)) {
    console.log(`  ${group.padEnd(22)} ${formatBytes(size)}`);
  }
  if (dataGzipSize > 0) {
    console.log(`Registry data (gzipped): ${formatBytes(dataGzipSize)}`);
  }

  console.log("\nTop 10 largest packed files:");
  for (const f of topFiles) {
    console.log(`  ${f.path.padEnd(40)} ${formatBytes(f.size)}`);
  }

  // Measure Static API index files: index.json, search-index.json, all.json
  let apiDir = options?.apiDir ?? resolve("dist/site/api/v1");
  let tempCreated = false;
  if (!existsSync(join(apiDir, "index.json"))) {
    apiDir = mkdtempSync(join(tmpdir(), "ebb-size-static-api-"));
    tempCreated = true;
    await generateStaticApi({ outDir: apiDir });
  }

  let indexGzip = 0;
  let searchGzip = 0;
  let allGzip = 0;

  try {
    const indexBuf = readFileSync(join(apiDir, "index.json"));
    indexGzip = gzipSync(indexBuf).length;

    const searchBuf = readFileSync(join(apiDir, "search-index.json"));
    searchGzip = gzipSync(searchBuf).length;

    const allBuf = readFileSync(join(apiDir, "all.json"));
    allGzip = gzipSync(allBuf).length;
  } finally {
    if (tempCreated) {
      rmSync(apiDir, { recursive: true, force: true });
    }
  }

  console.log("\nStatic API index files (gzipped):");
  console.log(`  index.json:        ${formatBytes(indexGzip)} (budget: ${formatBytes(apiBudgets.indexGzip)})`);
  console.log(`  search-index.json: ${formatBytes(searchGzip)} (budget: ${formatBytes(apiBudgets.searchGzip)})`);
  console.log(`  all.json:          ${formatBytes(allGzip)} (budget: ${formatBytes(apiBudgets.allGzip)})`);

  // Measure Site Data output folder
  let siteDataDir = options?.siteDataDir ?? resolve("dist/site-data");
  let siteDataTempCreated = false;
  if (!existsSync(join(siteDataDir, "index.json"))) {
    siteDataDir = mkdtempSync(join(tmpdir(), "ebb-size-site-data-"));
    siteDataTempCreated = true;
    await generateSiteData({ outDir: siteDataDir });
  }

  let siteDataTotalBytes = 0;
  let siteDataTotalFiles = 0;
  try {
    function computeDirSize(dirPath: string): void {
      const entries = readdirSync(dirPath, { withFileTypes: true });
      for (const entry of entries) {
        const full = join(dirPath, entry.name);
        if (entry.isDirectory()) {
          computeDirSize(full);
        } else if (entry.isFile()) {
          siteDataTotalBytes += statSync(full).size;
          siteDataTotalFiles++;
        }
      }
    }
    computeDirSize(siteDataDir);
  } finally {
    if (siteDataTempCreated) {
      rmSync(siteDataDir, { recursive: true, force: true });
    }
  }

  const siteDataBudget = pkgJson.ebb?.siteDataBudget ?? SITE_DATA_BUDGET;

  console.log("\nSite Data output folder:");
  console.log(
    `  Total size:        ${formatBytes(siteDataTotalBytes)} (${siteDataTotalFiles} files) (budget: ${formatBytes(siteDataBudget)})`,
  );

  const budgetErrors = [...ruleErrors, ...packageBudgetErrors(pack, { packed: budget, unpacked: unpackedBudget })];
  let failed = budgetErrors.length > 0;
  for (const error of budgetErrors) console.error(`\n❌ Error: ${error}`);
  if (indexGzip > apiBudgets.indexGzip) {
    console.error(
      `\n❌ Error: index.json gzip size (${indexGzip} bytes) exceeds budget of ${apiBudgets.indexGzip} bytes!`,
    );
    failed = true;
  }
  if (searchGzip > apiBudgets.searchGzip) {
    console.error(
      `\n❌ Error: search-index.json gzip size (${searchGzip} bytes) exceeds budget of ${apiBudgets.searchGzip} bytes!`,
    );
    failed = true;
  }
  if (allGzip > apiBudgets.allGzip) {
    console.error(`\n❌ Error: all.json gzip size (${allGzip} bytes) exceeds budget of ${apiBudgets.allGzip} bytes!`);
    failed = true;
  }
  if (siteDataTotalBytes > siteDataBudget) {
    console.error(
      `\n❌ Error: Site data folder size (${siteDataTotalBytes} bytes) exceeds budget of ${siteDataBudget} bytes!`,
    );
    failed = true;
  }

  if (failed) {
    process.exit(1);
  }

  console.log("\n✅ Size checks passed (all within budget).");
  return {
    packedSize: pack.size,
    unpackedSize: pack.unpackedSize,
    budget,
    unpackedBudget,
    topFiles,
    dataGzipSize,
    staticApi: {
      indexGzip,
      searchGzip,
      allGzip,
    },
    siteData: {
      totalBytes: siteDataTotalBytes,
      budget: siteDataBudget,
      files: siteDataTotalFiles,
    },
  };
}

if (process.argv[1]?.endsWith("size.ts") || process.argv[1]?.endsWith("size.js")) {
  measureSize().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
