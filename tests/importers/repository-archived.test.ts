import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { claimDocument, registryClaim } from "../../tools/rule-checks/machine/claim.js";
import {
  gemRepository,
  readSelection,
  repositoryArchivedImporter,
  swiftRepository,
} from "../../tools/importers/repository-archived.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";

async function replay(type: "gem" | "swift", names: string[]) {
  const importer = repositoryArchivedImporter(type, names);
  const recording = await readRecording(`tests/importers/recordings/${importer.id}.json`);
  return { recording, output: await importer.import(replayContext(recording)) };
}

describe("repository archive importers", () => {
  it("drafts only the archived gem, the same way twice", async () => {
    const first = await replay("gem", ["htmlentities", "rake"]);
    assert.deepEqual(
      first.output.rules.map(({ purl, vers, event }) => [purl, vers, event]),
      [["pkg:gem/htmlentities", "vers:gem/*", "end-of-life"]],
    );
    assert.deepEqual((await replay("gem", ["htmlentities", "rake"])).output, first.output);
  });

  it("drafts only the archived Swift package", async () => {
    const { output } = await replay("swift", ["github.com/apple/swift-numerics", "github.com/peripheryapp/periphery"]);
    assert.deepEqual(
      output.rules.map(({ purl }) => purl),
      ["pkg:swift/github.com/peripheryapp/periphery"],
    );
  });

  it("ignores a repository that does not carry the gem's name", () => {
    assert.equal(gemRepository("fastlane-sirp", { source_code_uri: "https://github.com/grempe/sirp" }), undefined);
    assert.equal(
      gemRepository("rails-html", { homepage_uri: "http://github.com/a/rails_html.git" })?.repository,
      "a/rails_html",
    );
    assert.equal(swiftRepository("gitlab.com/a/b"), undefined);
  });

  it("passes the claim gate only with the archive flag", async () => {
    const { recording, output } = await replay("gem", ["htmlentities", "rake"]);
    const rule = {
      ...output.rules[0]!,
      provenance: {
        observedAt: "2026-12-24",
        reviewedAt: "2026-12-24",
        reviewer: "ebb-importer",
        method: "imported" as const,
      },
    };
    const captures = new Map(
      recording.responses.map(({ url, body }) => [
        url,
        { url, body: body!, at: "2026-12-24", sha256: createHash("sha256").update(body!).digest("hex") },
      ]),
    );
    const reference = (url: string, pointer: string) => ({ url, pointer, sha256: captures.get(url)!.sha256 });
    const [repository, metadata] = rule.sources.map(({ url }) => url) as [string, string];
    const declared = gemRepository("htmlentities", claimDocument(metadata, captures.get(metadata)!.body) as object)!;
    const gem = reference(metadata, declared.pointer);
    assert.equal(registryClaim(rule, [reference(repository, "/archived"), gem], captures).reason, undefined);
    assert.ok(registryClaim(rule, [gem], captures).reason);
  });

  it("freezes both cohorts", async () => {
    for (const [type, size] of [
      ["gem", 386],
      ["swift", 28],
    ] as const) {
      const { packages } = await readSelection(type);
      const report = JSON.parse(
        await readFile(`metrics/coverage/${type === "gem" ? "rubygems" : "swiftpm"}-archived.json`, "utf8"),
      ) as { coverage: { denominator: number } };
      assert.deepEqual([packages.length, report.coverage.denominator], [size, size]);
    }
  });
});
