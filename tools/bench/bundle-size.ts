import { gzipSync } from "node:zlib";
import { build } from "esbuild";

// https://developers.cloudflare.com/workers/platform/limits/#worker-size
export const workerRawLimit = 64 * 1024 * 1024;
export const workerGzipBudget = 657 * 1024;
export const npmBundleBudget = 1_025_000;

export async function workerBundleSize(entry = "./dist/src/browser.js", resolveDir = process.cwd()) {
  const bundle = await build({
    stdin: {
      contents: `
        import { check } from "${entry}";
        export default {
          async fetch(request) {
            const url = new URL(request.url);
            const purl = url.searchParams.get("purl") || "pkg:npm/request";
            const version = url.searchParams.get("version") || "2.88.2";
            const result = check(purl, version);
            return new Response(JSON.stringify(result), {
              headers: { "content-type": "application/json" },
            });
          },
        };
      `,
      resolveDir,
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    minify: true,
    write: false,
    conditions: ["workerd", "worker", "edge-light", "browser"],
  });
  const text = bundle.outputFiles[0]!.text;
  return { rawBytes: Buffer.byteLength(text, "utf8"), gzipBytes: gzipSync(text).length };
}

export async function bundleNpmData() {
  const bundle = await build({
    stdin: {
      contents: `import npmRules from "./dist/src/data/ecosystems/npm.js"; console.log(npmRules.length);`,
      resolveDir: process.cwd(),
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    write: false,
    minifyWhitespace: true,
    metafile: true,
    treeShaking: true,
  });
  const text = bundle.outputFiles[0]!.text;
  return {
    text,
    bytes: Buffer.byteLength(text, "utf8"),
    inputs: Object.keys(bundle.metafile!.inputs),
  };
}

export async function workerBundleBudgetErrors() {
  const worker = await workerBundleSize();
  const errors: string[] = [];
  if (worker.rawBytes >= workerRawLimit)
    errors.push(`Worker raw size ${worker.rawBytes} exceeds the ${workerRawLimit}-byte limit`);
  if (worker.gzipBytes >= workerGzipBudget)
    errors.push(`Worker gzip size ${worker.gzipBytes} exceeds the ${workerGzipBudget}-byte budget`);
  return errors;
}

export async function npmBundleBudgetErrors() {
  const [npm, errors] = await Promise.all([bundleNpmData(), workerBundleBudgetErrors()]);
  if (npm.bytes >= npmBundleBudget)
    errors.unshift(`npm bundle size ${npm.bytes} exceeds the ${npmBundleBudget}-byte budget`);
  return errors;
}
