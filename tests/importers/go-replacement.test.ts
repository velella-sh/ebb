import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { GO_MODULE_CANDIDATES } from "../../tools/importers/go-2.js";
import { goModUrl, latestUrl, moduleInfo } from "../../tools/importers/go-mod.js";
import { goReplacement } from "../../tools/importers/go-replacement.js";

test("confirms named successors against recorded latest non-deprecated proxy modules", async () => {
  const paths = ["go-2", "go-retract"];
  const responses = new Map<string, string>();
  for (const path of paths) {
    const data = JSON.parse(await readFile(`tests/importers/recordings/${path}.json`, "utf8")) as {
      responses: { url: string; body: string }[];
    };
    for (const row of data.responses) responses.set(row.url, row.body);
  }
  const expected = [
    "cloud.google.com/go/pubsub/v2",
    "github.com/cncf/xds/go",
    undefined,
    "google.golang.org/protobuf",
    "github.com/rabbitmq/amqp091-go",
    undefined,
  ];
  const context = {
    now: new Date("2026-12-05"),
    async fetchText(url: string) {
      assert.ok(responses.has(url), url);
      return responses.get(url)!;
    },
  };
  for (const [index, module] of GO_MODULE_CANDIDATES.entries()) {
    // Read the original deprecation paragraph from the pinned source's module file.
    const all = [...responses].filter(([url]) => url.includes(`/${module}/@v/`) && url.endsWith(".mod"));
    const paragraph = all.map(([, body]) => moduleInfo(body)?.deprecated).find((value) => value !== undefined);
    assert.ok(paragraph !== undefined, module);
    const result = await goReplacement(module, paragraph, context);
    assert.equal(result?.name, expected[index], module);
    if (result) assert.equal(result.kind, "alternative");
  }
  const moved = await goReplacement("github.com/golang/protobuf", "moved to google.golang.org/protobuf.", context);
  assert.equal(moved?.kind, "successor");
  assert.equal(
    await goReplacement("github.com/golang/protobuf", "Migrate to the next major version.", context),
    undefined,
  );
  const knownDeprecated = await goReplacement("example.com/retired", "use github.com/golang/protobuf instead", context);
  assert.equal(knownDeprecated, undefined);
  const latest = JSON.parse(responses.get(latestUrl("google.golang.org/protobuf"))!) as { Version: string };
  assert.ok(responses.has(goModUrl("google.golang.org/protobuf", latest.Version)));
});
