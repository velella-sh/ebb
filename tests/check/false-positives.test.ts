import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { withConsumer } from "../../tools/docs-examples/consumer.js";
import { test } from "node:test";
import { check } from "../../src/index.js";
import { measure } from "./false-positive-corpus.js";

test("public canary preserves intended rules and rejects false positives across all four categories", () => {
  const expected = { negatives: 12, positives: 36, failures: [] };
  assert.deepEqual(measure(check), expected);
  const tarball = process.env.EBB_TEST_TARBALL;
  if (!tarball) return;
  withConsumer(
    process.cwd(),
    undefined,
    (cwd) => {
      const script = `
      import { check } from "@velella/ebb";
      process.chdir(process.argv[1]);
      const { measure } = await import(${JSON.stringify(new URL("./false-positive-corpus.js", import.meta.url).href)});
      console.log(JSON.stringify(measure(check)));
    `;
      const result = execFileSync(process.execPath, ["--input-type=module", "-e", script, process.cwd()], {
        cwd,
        encoding: "utf8",
      });
      assert.deepEqual(JSON.parse(result), expected);
    },
    resolve(tarball),
  );
});
