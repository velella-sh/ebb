import assert from "node:assert/strict";
import { test } from "node:test";
import { readableWhenEmpty } from "../../tools/importers/readable.js";
import type { DraftRule, Importer, ImporterContext } from "../../tools/importers/types.js";

test("an empty run reports the rows it read, a run with drafts does not", async () => {
  const importer = (rules: DraftRule[]) =>
    readableWhenEmpty({ import: async () => ({ rules, notes: [] }) } as unknown as Importer, 2);
  const context = {} as ImporterContext;
  assert.equal((await importer([]).import(context)).sourceRows, 2);
  assert.equal((await importer([{} as DraftRule]).import(context)).sourceRows, undefined);
});
