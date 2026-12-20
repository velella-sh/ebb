import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { ErrorObject } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import { buildDataBundle } from "../../src/data-bundle.js";
import type { RegistryV2 } from "../../src/registry.js";
import {
  lifecycleSchemaUrl,
  publishLifecycleSchemas,
  verifyPublishedLifecycleSchemas,
} from "../../tools/static-api/schemas.js";
import { lifecycleSchemaDir, lifecycleValidators, readJson, registryPaths } from "./fixtures.js";

test("every rule document and component table validates against its lifecycle schema", async () => {
  const schemas = await lifecycleValidators();
  const validateRegistry = schemas.get("document");
  const failures: string[] = [];
  for (const path of await registryPaths()) {
    const registry = (await readJson(path)) as unknown as RegistryV2;
    if (!validateRegistry(registry)) {
      for (const issue of validateRegistry.errors ?? []) {
        const match = /^\/rules\/(\d+)/u.exec(issue.instancePath);
        const id = match === null ? "" : (registry.rules?.[Number(match[1])]?.id ?? "");
        failures.push(`${path}${issue.instancePath} ${id}: ${issue.message}${detail(issue)}`);
      }
    }
  }

  const cpeAliases = new Ajv2020({ allErrors: true }).compile(await readJson("schemas/cpe-aliases.v1.schema.json"));
  const profiles = new Map([
    ["ebb.compat.v1", schemas.get("runtime-support")],
    ["ebb.image-variants.v1", schemas.get("image-variants")],
    ["ebb.codenames.v1", schemas.get("codenames")],
    ["ebb.release-history.v1", schemas.get("release-history")],
    ["ebb.release-metadata.v1", schemas.get("release-metadata")],
    ["ebb.prediction.v1", schemas.get("prediction")],
    ["ebb.cpe-aliases.v1", cpeAliases],
  ]);
  for (const file of (await readdir("registry/tables")).filter((name) => name.endsWith(".json")).sort()) {
    const path = "registry/tables/" + file;
    const table = await readJson(path);
    const validate = profiles.get(String(table.schemaVersion));
    assert.ok(validate, `No schema for ${path} (${String(table.schemaVersion)})`);
    if (!validate(table)) {
      for (const issue of validate.errors ?? [])
        failures.push(`${path}${issue.instancePath}: ${issue.message}${detail(issue)}`);
    }
  }
  assert.deepEqual(failures, []);
});

function detail(issue: ErrorObject): string {
  return " " + JSON.stringify(issue.params);
}

test("all stable schema references compile and the shipped bundle format validates", async () => {
  const schemas = await lifecycleValidators();
  assert.deepEqual(schemas.files, [
    "bundle-manifest.schema.json",
    "codenames.schema.json",
    "declaration.schema.json",
    "document.schema.json",
    "image-variants.schema.json",
    "prediction.schema.json",
    "release-history.schema.json",
    "release-metadata.schema.json",
    "rule.schema.json",
    "runtime-support.schema.json",
  ]);
  for (const file of schemas.files) schemas.get(file.replace(/\.schema\.json$/u, ""));
  const validate = schemas.get("bundle-manifest");
  const bundle = await buildDataBundle({
    root: process.cwd(),
    createdAt: "2026-11-11T00:00:00Z",
    minimumEbbVersion: "0.2.0",
  });
  assert.ok(validate(bundle), JSON.stringify(validate.errors));
  const broken = structuredClone(bundle);
  const rules = broken.files["registry/npm.json"]!.rules as Record<string, unknown>[];
  delete rules[0]!.sources;
  assert.equal(validate(broken), false);
  assert.ok(
    validate.errors?.some(
      (error) => error.instancePath === "/files/registry~1npm.json/rules/0" && error.keyword === "required",
    ),
  );
  delete (broken.manifest as { sequence?: number }).sequence;
  assert.equal(validate(broken), false);
  assert.ok(validate.errors?.some((error) => error.instancePath === "/manifest" && error.keyword === "required"));
});

test("lifecycle schema deploy and smoke checks use the canonical IDs and reject byte changes", async (t) => {
  const out = await mkdtemp(join(tmpdir(), "ebb-lifecycle-schemas-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  await publishLifecycleSchemas(process.cwd(), out);
  const files = await readdir(out);
  const published = new Map<string, Uint8Array<ArrayBuffer>>();
  for (const file of files) {
    const bytes = await readFile(join(out, file));
    assert.deepEqual(bytes, await readFile(join(lifecycleSchemaDir, file)));
    published.set(lifecycleSchemaUrl + file, new Uint8Array(bytes));
  }
  const fetchFn: typeof fetch = async (id) => {
    const bytes = published.get(String(id));
    return bytes ? new Response(bytes) : new Response(null, { status: 404 });
  };
  await verifyPublishedLifecycleSchemas(process.cwd(), fetchFn);
  published.set(lifecycleSchemaUrl + "rule.schema.json", new TextEncoder().encode("{}"));
  await assert.rejects(verifyPublishedLifecycleSchemas(process.cwd(), fetchFn), /rule\.schema\.json differs/u);
  published.delete(lifecycleSchemaUrl + "rule.schema.json");
  await assert.rejects(
    verifyPublishedLifecycleSchemas(process.cwd(), fetchFn),
    /rule\.schema\.json returned HTTP 404/u,
  );
});
