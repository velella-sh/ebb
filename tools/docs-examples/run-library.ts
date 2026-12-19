import { symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Outcome, runNode, skip, withConsumer } from "./consumer.js";
import { type Block, inventory } from "./inventory.js";

export function runLibrary(blocks: readonly Block[], cwd: string): Outcome[] {
  // Expose only the two pinned example dependencies to the temporary consumer.
  if (blocks.some((block) => block.file === join("docs", "migrations.md"))) {
    for (const name of ["lru-cache", "uuid"]) {
      symlinkSync(resolve("node_modules", name), join(cwd, "node_modules", name), "junction");
    }
  }
  return blocks
    .filter((block) => block.kind === "library code")
    .map((block, index) => {
      const skipped = skip(block);
      if (skipped) return skipped;
      const path = join(cwd, `ebb-example-${index}.${block.language.startsWith("t") ? "ts" : "mjs"}`);
      writeFileSync(path, block.code);
      try {
        const child = runNode(cwd, ["--experimental-strip-types", path]);
        if (child.status === 0) return { block, status: "run" };
        const detail = child.error?.message ?? (child.stderr.trim() || child.stdout.trim());
        return { block, status: "failed", detail };
      } finally {
        unlinkSync(path);
      }
    });
}

if (import.meta.main) {
  const root = process.cwd();
  const outcomes = withConsumer(root, undefined, (cwd) => runLibrary(inventory(root), cwd));
  const failures = outcomes.filter((entry) => entry.status === "failed");
  for (const { block, detail } of failures) console.error(`${block.file}:${block.line}: ${detail}`);
  const passed = outcomes.filter((entry) => entry.status === "run").length;
  console.log(
    `Library examples: ${passed} passed, ${failures.length} failed, ${outcomes.length - passed - failures.length} skipped`,
  );
  if (failures.length) process.exitCode = 1;
}
