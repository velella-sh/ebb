import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { parseVers, versContains } from "../../src/vers.js";
import { goModUrl, latestUrl } from "../../tools/importers/go-mod.js";
import { goRetractionsVers, parseGoRetractions } from "../../tools/importers/go-retract.js";

test("replays official grpc, IBM Sarama, and go-sqlite3 retractions with exact boundaries", async () => {
  const { responses } = JSON.parse(await readFile("tests/importers/recordings/go-retract.json", "utf8")) as {
    responses: { url: string; body: string }[];
  };
  const expected = [
    { module: "google.golang.org/grpc", hit: "v1.74.1", miss: "v1.74.2", reason: "published prematurely" },
    { module: "github.com/IBM/sarama", hit: "v1.32.0", miss: "v1.32.1", reason: "producer hangs on retry" },
    {
      module: "github.com/mattn/go-sqlite3",
      hit: "v2.0.5+incompatible",
      miss: "v2.0.8+incompatible",
      reason: "Accidental",
    },
  ];
  for (const { module, hit, miss, reason } of expected) {
    const latest = JSON.parse(responses.find((row) => row.url === latestUrl(module))!.body) as { Version: string };
    const source = responses.find((row) => row.url === goModUrl(module, latest.Version))!.body;
    const directives = parseGoRetractions(source);
    assert.ok(directives.some(({ rationale }) => rationale.includes(reason)));
    const vers = parseVers(goRetractionsVers(directives)!);
    assert.ok(versContains(vers, hit));
    assert.ok(!versContains(vers, miss));
  }
  assert.ok(latestUrl("github.com/IBM/sarama").includes("/!i!b!m/sarama/"));
});

test("inherits a block rationale only for undocumented entries and merges overlapping intervals", () => {
  const directives = parseGoRetractions(
    "// duplicate releases\nretract (\n v1.0.0 // entry rationale\n [v1.0.0, v1.2.0]\n)\nretract v2.0.0\n",
  );
  assert.deepEqual(
    directives.map(({ rationale }) => rationale),
    ["entry rationale", "duplicate releases", ""],
  );
  const vers = goRetractionsVers(directives)!;
  assert.ok(versContains(vers, "v1.1.0"));
  assert.ok(versContains(vers, "v2.0.0"));
  assert.ok(!versContains(vers, "v1.3.0"));
});
