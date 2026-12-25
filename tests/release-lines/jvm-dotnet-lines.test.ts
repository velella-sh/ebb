import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { isIsoDate } from "../../src/registry.js";

interface Product {
  product: string;
  policy: string | null;
  accessedAt: string | null;
  note?: string;
  lines: { line: string; end: string | null }[];
}

test("the JVM and .NET support record cites a policy for every line it lists", async () => {
  const file = new URL("../../../metrics/coverage/jvm-dotnet-lines.json", import.meta.url);
  const { products } = JSON.parse(await readFile(file, "utf8")) as { products: Product[] };
  assert.deepEqual(products.map(({ product }) => product).sort(), [
    "ef-core",
    "hibernate",
    "quarkus",
    "spring-framework",
    "tomcat",
  ]);
  for (const { product, policy, accessedAt, note, lines } of products) {
    if (policy === null) {
      // A product without a recorded policy says why and claims no line dates.
      assert.ok(note && lines.length === 0, product);
      continue;
    }
    assert.ok(policy.startsWith("https://") && isIsoDate(accessedAt) && lines.length > 0, product);
    assert.equal(new Set(lines.map(({ line }) => line)).size, lines.length, product);
    for (const { line, end } of lines) assert.ok(end === null || isIsoDate(end), `${product} ${line}`);
  }
});
