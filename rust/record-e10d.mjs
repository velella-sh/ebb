// Records what the TypeScript modules of E10d answer while their own tests run, for
// crates/ebb-tools/tests/e10d.rs. Run `npm run build` first; dist/ is restored afterwards.
//
//   node rust/record-e10d.mjs
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

const out = "crates/ebb-tools/tests/fixtures/e10d.json";
const log = join(tmpdir(), `e10d-${process.pid}.jsonl`);

// Functions recorded call by call.
const modules = {
  "actions-archived": "declaredSuccessor",
  container: "officialTags",
  "container-tag-history": "historicalTagEvidence",
  "container-tags":
    "officialImageUrl libraryBlob observedTags validateImageSelection checkMappings endedImageLines existingImageRules draftEndedImageLines",
  "database-1": "toIsoDate parseVersioningTable",
  "helm-deprecated": "helmIndexUrl readHelmIndex helmChartPurl",
  "image-variants": "parseFields fieldList importImageVariants",
  "jvm-images": "jvmImageSource jvmImageDrafts",
  "jvm-vendors": "jvmPolicyDrafts",
  "kubernetes-1": "parseKubernetesDeprecationGuide",
  "kubernetes-gates": "readGate gateRemovals",
  "managed-calendars": "exactScheduleDay monthEnd replayManagedCalendar",
  "repository-archived": "gemRepository swiftRepository coverageReport",
  "runner-images": "parseLongDate parseImageTable runnerRetirementDate",
  "server-software": "serverImageSource serverSuccessor serverImageRules",
  "serverless-1": "sectionAfterHeading firstTable parseRuntimeTable runtimeFamily pickReplacement",
  "serverless-2": "parseGCloudRuntimePage runtimeFamily pickReplacement",
  "shell-1": "toIsoDate parseSupportTables",
  "terraform-2": "datedStatements guideReplacements",
  "terraform-3": "terraformBlockPurl",
  "terraform-schema": "trimSchema",
  "terraform-schema-diff": "schemaFindings",
};

// Importers, or factories of one, recorded with every response their run read.
const importers = {
  "actions-archived": "createArchivedActionsImporter archivedActionsImporter",
  "ci-images-1": "ciImagesImporter",
  cle: "cleImporter",
  container: "containerOfficialImagesImporter",
  "container-tags": "containerTagsImporter",
  "database-1": "postgresqlVersioningImporter",
  "database-2": "databaseVendorLifecycleImporter",
  "github-actions": "githubActionsRuntimeImporter githubActions",
  "helm-deprecated": "helmDeprecatedImporter selectedHelmImporter",
  "image-variants": "imageVariantsImporter",
  "jvm-vendors": "jvmVendorImporter",
  "kubernetes-1": "kubernetesDeprecationGuideImporter",
  "kubernetes-2": "kubernetesReleasesImporter",
  "kubernetes-gates": "kubernetesGateImporter",
  "managed-draft": "managedImporter",
  "repository-archived": "repositoryArchivedImporter",
  "runner-images": "createRunnerImagesImporter runnerImagesImporter",
  "server-software": "serverImporters",
  "serverless-1": "awsLambdaRuntimesImporter",
  "serverless-2": "gcloudFunctionsRuntimesImporter",
  "shell-1": "powershellLifecycleImporter",
  "terraform-1": "terraformCliImporter",
  "terraform-2": "terraformProviderGuidesImporter",
  "terraform-3": "terraformSchemaImporter",
};

// Loaded by every wrapper: serializes one call and appends it to the log.
const recorder = `
import { appendFileSync } from "node:fs";
class Opaque extends Error {}
function plain(value) {
  if (typeof value === "function") throw new Opaque();
  if (value === null || typeof value !== "object") return value;
  if (value instanceof RegExp) return value.source;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof URL) return value.href;
  if (value instanceof Set) return [...value].map(plain);
  if (value instanceof Map) return [...value].map(([k, v]) => [k, plain(v)]);
  if (ArrayBuffer.isView(value)) throw new Opaque();
  if (Array.isArray(value)) return value.map((item) => (item === undefined ? null : plain(item)));
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => [k, plain(v)]));
}
export function write(f, a, outcome) {
  try {
    const line = JSON.stringify({ f, a: plain(a), ...("e" in outcome ? outcome : { r: plain(outcome.r ?? null) }) });
    if (line.length < 30000) appendFileSync(process.env.E10D_LOG, line + "\\n");
  } catch (error) {
    if (!(error instanceof Opaque)) throw error;
  }
}
function observed(run, args, done, failed) {
  try {
    const result = run(...args);
    return result instanceof Promise ? result.then(done, failed) : done(result);
  } catch (error) {
    failed(error);
  }
}
export function wrap(name, fn) {
  return function (...args) {
    let before;
    try {
      before = structuredClone(args);
    } catch {
      before = args;
    }
    return observed(
      (...x) => fn.apply(this, x),
      args,
      (r) => (write(name, before, { r }), r),
      (error) => {
        write(name, before, { e: error.message });
        throw error;
      },
    );
  };
}
function watched(importer, given) {
  return {
    ...importer,
    async import(context) {
      const read = [];
      const seen = (url, options, outcome) => read.push({ url, body: options?.body, ...outcome });
      const strict = {
        ...context,
        now: context.now,
        async fetchText(url, options) {
          try {
            const text = await context.fetchText(url, options);
            seen(url, options, { text });
            return text;
          } catch (error) {
            seen(url, options, { error: error.message });
            throw error;
          }
        },
      };
      const call = () => [importer.id, given(), context.now.toISOString(), read];
      try {
        const result = await importer.import.call(this, strict);
        write("import", call(), { r: result });
        return result;
      } catch (error) {
        write("import", call(), { e: error.message });
        throw error;
      }
    },
  };
}
export function wrapImporter(value) {
  if (Array.isArray(value)) return value.map(wrapImporter);
  if (typeof value !== "function") return watched(value, () => []);
  return (...args) => {
    // A selection given as a function is recorded as what it returned.
    const given = [...args];
    const passed = args.map((arg, index) =>
      typeof arg === "function"
        ? async (...x) => (given[index] = await arg(...x))
        : arg,
    );
    const built = value(...passed);
    return watched(built, () => given);
  };
}
`;

const wrapped = [];
writeFileSync("dist/tools/e10d-recorder.js", recorder);
try {
  for (const module of new Set([...Object.keys(modules), ...Object.keys(importers)])) {
    const path = `dist/tools/importers/${module}.js`;
    const original = path.replace(/\.js$/, ".orig.js");
    renameSync(path, original);
    wrapped.push([path, original]);
    const names = (list) => list?.split(" ") ?? [];
    writeFileSync(
      path,
      [
        `export * from "./${basename(original)}";`,
        `import * as m from "./${basename(original)}";`,
        `import { wrap, wrapImporter } from "../e10d-recorder.js";`,
        ...names(modules[module]).map((name) => `export const ${name} = wrap("${module}.${name}", m.${name});`),
        ...names(importers[module]).map((name) => `export const ${name} = wrapImporter(m.${name});`),
      ].join("\n"),
    );
  }

  const imports = new RegExp(
    `importers/(${[...Object.keys(modules), ...Object.keys(importers)].join("|")})\\.js`,
  );
  const tests = readdirSync("dist/tests", { recursive: true })
    .filter((file) => file.endsWith(".test.js") && !file.endsWith("replay.test.js"))
    .map((file) => join("dist/tests", file))
    .filter((file) => imports.test(readFileSync(file, "utf8")));
  writeFileSync(log, "");
  spawnSync(process.execPath, ["--test", ...tests], {
    env: { ...process.env, E10D_LOG: log },
    stdio: "ignore",
  });
} finally {
  for (const [path, original] of wrapped) if (existsSync(original)) renameSync(original, path);
  rmSync("dist/tools/e10d-recorder.js", { force: true });
}

// The first distinct calls of each function and importer, so the fixture stays readable.
const kept = new Map();
for (const line of readFileSync(log, "utf8").split("\n").filter(Boolean)) {
  // Recorded pages carry maintainers' addresses; the fixture does not need them.
  if (/[\w.+-]+@(gmail|outlook|hotmail|yahoo|proton)\.[a-z]+/.test(line)) continue;
  const call = JSON.parse(line);
  const name = call.f === "import" ? `import ${call.a[0]}` : call.f;
  const calls = kept.get(name) ?? new Set();
  if (calls.size < 12) calls.add(line);
  kept.set(name, calls);
}
const lines = [...kept.keys()].sort().flatMap((name) => [...kept.get(name)].sort());
writeFileSync(out, `[\n${lines.join(",\n")}\n]\n`);
rmSync(log);
console.log(`${lines.length} calls -> ${out}`);
console.log([...kept].map(([name, calls]) => `${name}:${calls.size}`).join("\n"));
