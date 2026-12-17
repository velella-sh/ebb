import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { ImporterError, type ImporterContext } from "../types.js";

/** A checkpoint belongs to one scan and one candidate pin. Replays consume the same responses. */
export async function scanCheckpoint(inner: ImporterContext, directory: string, key: string, cap: number) {
  const path = join(directory, createHash("sha256").update(key).digest("hex"));
  await mkdir(path, { recursive: true });
  const dateFile = join(path, "started-at");
  await writeFile(dateFile, inner.now.toISOString(), { flag: "wx" }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "EEXIST") throw error;
  });
  const now = new Date(await readFile(dateFile, "utf8"));
  let requests = 0;
  const context: ImporterContext = {
    now,
    async fetchText(url, options) {
      const { refresh, ...request } = options ?? {};
      const file = join(
        path,
        createHash("sha256")
          .update(JSON.stringify([url, options === undefined ? undefined : request]))
          .digest("hex"),
      );
      const prior = refresh
        ? undefined
        : await readFile(file).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== "ENOENT") throw error;
          });
      if (prior !== undefined) {
        const text = prior[0] === 0x1f ? gunzipSync(prior).toString("utf8") : prior.toString("utf8");
        const { body, error } = JSON.parse(text) as { body?: string; error?: string };
        if (error !== undefined) throw new ImporterError(error);
        return body!;
      }
      if (requests >= cap) throw new ImporterError(`Registry scan paused: request cap (${cap}) reached.`);
      requests++;
      let result: { body: string } | { error: string };
      try {
        result = { body: await inner.fetchText(url, options) };
      } catch (error) {
        const message = (error as Error).message;
        if (!/HTTP (?:404|410)\b/u.test(message)) throw new ImporterError(`Registry scan paused: ${message}`);
        result = { error: message };
      }
      const temporary = `${file}.${randomUUID()}.tmp`;
      const text = JSON.stringify(result);
      await writeFile(temporary, text.length >= 4096 ? gzipSync(text) : text);
      await rename(temporary, file);
      if ("error" in result) throw new ImporterError(result.error);
      return result.body;
    },
  };
  return context;
}
