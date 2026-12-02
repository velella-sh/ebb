import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const lifecycleSchemaDirectory = "schemas/lifecycle/1.0";
export const lifecycleSchemaUrl = "https://velella.sh/ebb/schemas/lifecycle/1.0/";

async function readLifecycleSchemas(root: string) {
  const directory = join(root, lifecycleSchemaDirectory);
  const files = (await readdir(directory)).filter((file) => file.endsWith(".schema.json")).sort();
  if (files.length === 0) throw new Error("No lifecycle schemas found");
  return Promise.all(
    files.map(async (file) => {
      const bytes = await readFile(join(directory, file));
      const { $id } = JSON.parse(bytes.toString("utf8")) as { $id?: string };
      if ($id !== lifecycleSchemaUrl + file) throw new Error(`Invalid lifecycle schema $id in ${file}: ${$id}`);
      return { file, url: $id, bytes };
    }),
  );
}

export async function publishLifecycleSchemas(root: string, outDir: string): Promise<void> {
  const schemas = await readLifecycleSchemas(root);
  await mkdir(outDir, { recursive: true });
  await Promise.all(schemas.map(({ file, bytes }) => writeFile(join(outDir, file), bytes)));
}

export async function verifyPublishedLifecycleSchemas(root: string, fetchFn: typeof fetch = fetch): Promise<void> {
  const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  await Promise.all(
    (await readLifecycleSchemas(root)).map(async ({ url, bytes }) => {
      const response = await fetchFn(url, { cache: "no-store", redirect: "error" });
      if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
      if (digest(new Uint8Array(await response.arrayBuffer())) !== digest(bytes)) {
        throw new Error(`${url} differs from the checked-in JSON Schema`);
      }
    }),
  );
}
