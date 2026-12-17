import { writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";

/** Measure the actual HTTP attempts, even when the draft does not finish. */
export async function measureHttpRun<T>(
  path: string | undefined,
  importers: readonly string[],
  selection: string | undefined,
  run: (onRequest: (() => void) | undefined) => Promise<T>,
): Promise<T> {
  if (!path) return run(undefined);
  const start = performance.now();
  let requests = 0;
  let failed = true;
  try {
    const result = await run(() => requests++);
    failed = false;
    return result;
  } finally {
    await writeFile(
      path,
      `${JSON.stringify(
        {
          version: 1,
          importers,
          selection: selection ?? null,
          requests,
          durationMs: Math.round(performance.now() - start),
          failed,
        },
        null,
        2,
      )}\n`,
    );
  }
}
