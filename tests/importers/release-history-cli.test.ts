import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { cli, sandbox } from "./sandbox.js";

type Capture = { file: string; kind?: string; git?: string };

const day = "2026-12-01";
const bodies: Record<string, unknown> = {
  npm: { versions: { "1.0.0": {}, "1.1.0": {} }, time: { "1.0.0": day, "1.1.0": "2027-05-01" } },
  node: [{ version: "v24.1.0", date: day }],
  rubygems: [
    { number: "8.1.0", platform: "ruby", created_at: day },
    { number: "8.2.0", platform: "java", created_at: day },
  ],
  julia: { "1.12.0": { stable: true }, "1.13.0-rc1": { stable: false } },
  zig: { "0.15.1": { date: day }, master: {} },
  dotnet: { "releases-index": [{ "channel-version": "10.0", "releases.json": "https://example.test/10.json" }] },
};

describe("release history command line", () => {
  it("rebuilds selected products from saved publisher captures", async () => {
    const directory = await sandbox();
    const sources = JSON.parse(await readFile("tools/importers/release-history-sources.json", "utf8")) as Record<
      string,
      { captures: Capture[] }
    >;
    const products = ["julia", "zig", "kotlin", "dotnet", "rails", "react-native", "nodejs", "unity"];
    for (const product of products)
      for (const { file, kind, git } of sources[product]!.captures) {
        const body = git
          ? "abc\trefs/tags/v2.3.0\n"
          : kind === "unity"
            ? { total: 2, limit: 1, offset: 0, results: [{ version: "2022.3.1f1", releaseDate: day }] }
            : ((kind && bodies[kind]) ?? "6000.1.2f1\nv24.1.0\n");
        await writeFile(join(directory, file), typeof body === "string" ? body : JSON.stringify(body));
        if (kind === "unity")
          await writeFile(
            join(directory, `${file}-1`),
            JSON.stringify({ total: 2, limit: 1, offset: 1, results: [{ version: "2022.3.2f1", releaseDate: day }] }),
          );
      }
    await writeFile(
      join(directory, "dotnet-10.0.raw"),
      JSON.stringify({ releases: [{ "release-date": day, runtime: { version: "10.0.1" } }] }),
    );
    const args = ["--captures", ".", "--date", "2026-12-20", ...products.flatMap((id) => ["--product", id])];
    const printed = await cli(directory, "importers/release-history", args);
    assert.equal(printed.code, 0, printed.stderr);
    const { output } = JSON.parse(printed.stdout) as {
      output: { products: { id: string; history: { lines: { id: string }[] } }[] };
    };
    const lines = (id: string) => output.products.find((item) => item.id === id)!.history.lines.map((line) => line.id);
    assert.ok(lines("julia").includes("1.12"));
    assert.ok(lines("rails").includes("8.1"));
    assert.ok(!lines("rails").includes("8.2"));

    const written = await cli(directory, "importers/release-history", [...args, "--write"]);
    assert.equal(written.code, 0, written.stderr);

    const unknown = await cli(directory, "importers/release-history", ["--product", "no-such-product"]);
    assert.match(unknown.stderr, /Unknown publication history product/u);
    const badDay = await cli(directory, "importers/release-history", ["--date", "yesterday"]);
    assert.match(badDay.stderr, /--date must be/u);
  });
});
