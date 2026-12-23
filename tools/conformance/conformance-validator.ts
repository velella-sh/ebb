import { readFile, writeFile } from "node:fs/promises";
import { Ajv2020 } from "ajv/dist/2020.js";
import _standalone from "ajv/dist/standalone/index.js";
import { build } from "esbuild";

const standaloneCode = _standalone as unknown as typeof _standalone.default;

const ajv = new Ajv2020({
  allErrors: true,
  inlineRefs: false,
  loopRequired: 3,
  loopEnum: 3,
  code: { source: true, esm: true, optimize: 2 },
});
for (const name of ["rule", "document", "declaration", "runtime-support", "image-variants"]) {
  ajv.addSchema(JSON.parse(await readFile(`schemas/lifecycle/${name}.schema.json`, "utf8")));
}
ajv.addSchema(JSON.parse(await readFile("schemas/evidence-resolution.v1.schema.json", "utf8")));
ajv.addSchema(JSON.parse(await readFile("schemas/support-context.v1.schema.json", "utf8")));
ajv.addSchema(JSON.parse(await readFile("schemas/lifecycle-consequences.v1.schema.json", "utf8")));
ajv.addSchema(JSON.parse(await readFile("schemas/python-compatibility.v1.schema.json", "utf8")));
ajv.addSchema(JSON.parse(await readFile("schemas/javascript-compatibility.v1.schema.json", "utf8")));
ajv.addSchema(JSON.parse(await readFile("schemas/database-driver-compatibility.v1.schema.json", "utf8")));
ajv.addSchema(JSON.parse(await readFile("schemas/kubernetes-compatibility.v1.schema.json", "utf8")));
ajv.addSchema(JSON.parse(await readFile("schemas/gpu-compatibility.v1.schema.json", "utf8")));
ajv.addSchema(JSON.parse(await readFile("schemas/support-optimizer.v1.schema.json", "utf8")));
ajv.addSchema(JSON.parse(await readFile("schemas/upgrade-paths.v1.schema.json", "utf8")));
ajv.addSchema(JSON.parse(await readFile("schemas/decision-diff.v1.schema.json", "utf8")));
const contents = standaloneCode(ajv, {
  validate: "https://velella.sh/ebb/schemas/lifecycle/document.schema.json",
  validateDeclaration: "https://velella.sh/ebb/schemas/lifecycle/declaration.schema.json",
  validateCompatibility: "https://velella.sh/ebb/schemas/lifecycle/runtime-support.schema.json",
  validateImageVariants: "https://velella.sh/ebb/schemas/lifecycle/image-variants.schema.json",
  validateEvidenceResolution: "https://velella.sh/ebb/schemas/evidence-resolution.v1.schema.json",
  validateSupportContext: "https://velella.sh/ebb/schemas/support-context.v1.schema.json",
  validateLifecycleConsequences: "https://github.com/velella-sh/ebb/schemas/lifecycle-consequences.v1.schema.json",
  validatePythonCompatibility: "https://velella.sh/ebb/schemas/python-compatibility.v1.schema.json",
  validateJavascriptCompatibility: "https://velella.sh/ebb/schemas/javascript-compatibility.v1.schema.json",
  validateDatabaseDriverCompatibility: "https://velella.sh/ebb/schemas/database-driver-compatibility.v1.schema.json",
  validateKubernetesCompatibility: "https://velella.sh/ebb/schemas/kubernetes-compatibility.v1.schema.json",
  validateGpuCompatibility: "https://velella.sh/ebb/schemas/gpu-compatibility.v1.schema.json",
  validateSupportOptimizer: "https://velella.sh/ebb/schemas/support-optimizer.v1.schema.json",
  validateUpgradePaths: "https://velella.sh/ebb/schemas/upgrade-paths.v1.schema.json",
  validateDecisionDiff: "https://github.com/velella-sh/ebb/schemas/decision-diff.v1.schema.json",
});
const result = await build({
  stdin: { contents, resolveDir: process.cwd() },
  outfile: "dist/src/conformance/validator.generated.mjs",
  bundle: true,
  minify: true,
  platform: "neutral",
  format: "esm",
  metafile: true,
  write: false,
});
if (Object.values(result.metafile.outputs).some(({ imports }) => imports.length !== 0)) {
  throw new Error("The standalone lifecycle validator must have no runtime imports.");
}
const [output] = result.outputFiles ?? [];
if (!output) throw new Error("The standalone lifecycle validator build produced no output.");
await writeFile(output.path, output.contents);
