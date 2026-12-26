import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { isIsoDate } from "../../src/registry.js";
import { versContains } from "../../src/vers.js";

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

test("every recorded line has an end date, a rule or a reason for having neither", async () => {
  const root = new URL("../../../", import.meta.url);
  const read = async (path: string) => JSON.parse(await readFile(new URL(path, root), "utf8"));
  const { products } = (await read("metrics/coverage/jvm-dotnet-lines.json")) as {
    products: (Product & { lines: { reason?: string }[] })[];
  };
  const { rules } = (await read("registry/java.json")) as { rules: { id: string }[] };
  for (const { product, lines } of products) {
    for (const { line, end, reason } of lines) {
      const declared =
        product === "hibernate" &&
        rules.some(({ id }) => id === `java.framework.hibernate.hibernate.hibernate.${line}.support`);
      assert.equal(Boolean(reason), !end && !declared, `${product} ${line}`);
    }
  }
});

test("every recorded line that has ended carries a rule", async () => {
  const root = new URL("../../../", import.meta.url);
  const read = async (path: string) => JSON.parse(await readFile(new URL(path, root), "utf8"));
  const { products } = (await read("metrics/coverage/jvm-dotnet-lines.json")) as {
    products: (Product & { purl: string; accessedAt: string })[];
  };
  const rules = [...(await read("registry/java.json")).rules, ...(await read("registry/dotnet.json")).rules] as {
    purl: string;
    vers: string;
    event: string;
  }[];
  for (const { product, purl, accessedAt, lines } of products) {
    for (const { line, end } of lines) {
      if (!end || end >= accessedAt) continue;
      assert.ok(
        rules.some(
          (rule) => rule.purl === purl && rule.event.startsWith("end-of") && versContains(rule.vers, `${line}.0`),
        ),
        `${product} ${line}`,
      );
    }
  }
});
