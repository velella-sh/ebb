import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { providerNames, trimSchema } from "../../tools/importers/terraform-schema.js";

const sha = "1".repeat(64);

test("provider pins include previous major, current major first and current major latest with registry digests", async () => {
  const { terraform, providers } = JSON.parse(await readFile("tools/importers/terraform-providers.json", "utf8"));
  assert.match(terraform.version, /^\d+\.\d+\.\d+$/);
  assert.match(terraform.linuxAmd64Sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(Object.keys(providers), providerNames);
  for (const pin of Object.values(providers) as Record<string, string>[]) {
    const [prior, first, latest] = Object.keys(pin);
    assert.equal(Object.keys(pin).length, 3);
    assert.match(first!, /^\d+\.0\.0$/);
    assert.equal(Number(first!.split(".")[0]), Number(prior!.split(".")[0]) + 1);
    assert.equal(first!.split(".")[0], latest!.split(".")[0]);
    for (const digest of Object.values(pin)) assert.match(digest, /^[0-9a-f]{64}$/);
  }
});

test("keeps only member names and deprecation observations from the requested provider schema", () => {
  const schema = {
    format_version: "1.0",
    provider_schemas: {
      "registry.terraform.io/hashicorp/aws": {
        resource_schemas: {
          aws_test: {
            block: {
              deprecated: true,
              description: "Use aws_new instead.",
              attributes: { untouched: { description: "incidental text" } },
              block_types: {
                nested: { block: { attributes: { old: { deprecated: true, description: "Use new instead." } } } },
              },
            },
          },
        },
        data_source_schemas: { aws_test: { block: { attributes: { id: {} } } } },
      },
    },
  };
  assert.deepEqual(trimSchema(schema, "aws", "6.0.0", sha), {
    provider: "aws",
    version: "6.0.0",
    sha256: sha,
    resource_schemas: {
      aws_test: {
        deprecated: true,
        description: "Use aws_new instead.",
        attributes: { "nested.old": { deprecated: true, description: "Use new instead." }, untouched: {} },
      },
    },
    data_source_schemas: { aws_test: { attributes: { id: {} } } },
  });
  assert.throws(() => trimSchema(schema, "google", "8.0.0", sha), /Missing HashiCorp google/);
  assert.throws(() => trimSchema(schema, "aws", "6.0.0-beta.1", sha), /stable version/);
});
