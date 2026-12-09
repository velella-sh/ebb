import assert from "node:assert/strict";
import { test } from "node:test";
import { npmDependencyClosure, type NpmPackument } from "../../tools/importers/npm-versions.js";

test("walks runtime and optional dependencies transitively and applies the same pinned download window", async () => {
  const window = { start: "2026-11-29", end: "2026-12-05" };
  const latest = (row: NonNullable<NpmPackument["versions"]>[string] & { devDependencies?: object }) => ({
    "dist-tags": { latest: "1.0.0" },
    versions: { "1.0.0": row },
  });
  const manifests: Record<string, NpmPackument> = {
    direct: latest({
      dependencies: { parent: "*" },
      optionalDependencies: { tiny: "*" },
      devDependencies: { ignored: "*" },
    }),
    parent: latest({ optionalDependencies: { inflight: "*" }, dependencies: { direct: "*" } }),
    inflight: latest({ deprecated: "Unsupported" }),
  };
  const read: string[] = [];
  const parents = await npmDependencyClosure(
    {
      now: new Date("2026-12-09"),
      async fetchText(url) {
        assert.match(url, /2026-11-29:2026-12-05/u);
        const names = url.split("/").at(-1)!.split(",");
        read.push(...names);
        return JSON.stringify(
          Object.fromEntries(
            names.map((name) => [name, { package: name, downloads: name === "tiny" ? 9 : 100_000, ...window }]),
          ),
        );
      },
    },
    { window, packages: [{ rank: 1, name: "direct", weeklyDownloads: 200_000 }] },
    async (name) => manifests[name],
  );
  assert.deepEqual({ ...parents }, { parent: "direct", inflight: "parent" });
  assert.deepEqual(read.sort(), ["inflight", "parent", "tiny"]);
});
