import type { DependencyRelease } from "../../src/dependency-graph.js";
import { buildDependencyGraph } from "../../tools/release/build-dependency-graph.js";

/** A two release npm history graph: `root` depends on `old` at 1.0.0 and drops it at 2.0.0. */
export async function historyGraph() {
  async function* records() {
    const record = (name: string, resolution: Record<string, Pick<DependencyRelease, "requirements">>) => ({
      registry: "npm" as const,
      record: {
        name,
        checked: "2025-01-01",
        versions: Object.keys(resolution).map((version): [string, string] => [version, "2024-01-01"]),
        lines: Object.fromEntries(
          Object.keys(resolution).map((version) => [version.split(".")[0]!, { version, dependencies: {} }]),
        ),
        resolution,
      },
    });
    yield record("root", { "1.0.0": { requirements: { old: "^1" } }, "2.0.0": { requirements: {} } });
    yield record("old", { "1.0.0": { requirements: {} } });
  }
  return (await buildDependencyGraph(records(), undefined, true)).bytes;
}
