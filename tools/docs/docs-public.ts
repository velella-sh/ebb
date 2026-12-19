import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { headline, loadNumbers } from "./docs-numbers.js";

export async function verifyPublic(version: string, request = fetch) {
  const expected = headline(loadNumbers());
  async function get(url: string) {
    const response = await request(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw Error(url + " returned " + response.status);
    return response;
  }
  const [github, npm, home] = await Promise.all([
    get("https://raw.githubusercontent.com/velella-sh/ebb/main/README.md"),
    get("https://registry.npmjs.org/@velella%2Febb"),
    get("https://velella.sh/ebb/"),
  ]);
  const metadata = (await npm.json()) as { "dist-tags": { latest: string }; readme: string };
  if (metadata["dist-tags"].latest !== version) throw Error("npm latest is not " + version);
  const failures = [];
  for (const [name, source] of Object.entries({
    GitHub: await github.text(),
    npm: metadata.readme,
    homepage: await home.text(),
  })) {
    const text = (source ?? "")
      .replace(/<[^>]+>/gu, " ")
      .replace(/&(?:middot|#183|#xb7);/giu, "·")
      .replace(/\s+/gu, " ");
    if (!text.includes(expected)) failures.push(name);
  }
  if (failures.length) throw Error(failures.join(", ") + " missing " + expected);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === "--built") {
    if (!readFileSync(process.argv[3]!, "utf8").includes(headline(loadNumbers()))) {
      throw Error("Missing released numbers in built homepage");
    }
  } else await verifyPublic(process.argv[2] ?? "");
}
