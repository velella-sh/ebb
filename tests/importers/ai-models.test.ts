import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { RegistryV2 } from "../../src/registry.js";
import { modelSources } from "../../tools/importers/ai-models.js";
import { modelNoticeChanges } from "../../tools/vendor-drift/scan.js";

test("the model refresh detects source amendments and missing notices", () => {
  const registry: RegistryV2 = JSON.parse(readFileSync("registry/ai-models.json", "utf8"));
  const source = modelSources["openai-api"].url;
  const rules = registry.rules.filter(({ sources }) => sources.some(({ url }) => url === source));
  const path = new URL(rules[0]!.sources[0]!.archiveUrl!).pathname.split("/").slice(4).join("/");
  const body = readFileSync(path, "utf8");
  const compare = (content: string) => modelNoticeChanges("openai-api", content, "2026-12-20", rules);
  assert.deepEqual(compare(body), []);
  const changed = body.replace(/^\|.*`tts-1`.*$/mu, (line) => line.replace("Jan 6, 2027", "Jan 8, 2027"));
  assert.deepEqual(compare(changed), ["Changed model notice: ai-models.openai-api.tts-1.shutdown"]);
  const missing = body.replace(/^\|.*`tts-1`.*$/mu, "");
  assert.deepEqual(compare(missing), ["Model notice no longer present: ai-models.openai-api.tts-1.shutdown"]);
  assert.match(compare("No table is visible")[0]!, /No unambiguous model notices/);
});
