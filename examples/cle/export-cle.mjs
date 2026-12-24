// Export one CLE document per SBOM component, then judge each component with the written file.
// Usage: node export-cle.mjs <sbom.json> [output-directory]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { rulesFor } from "@velella/ebb";
import { parsePurl } from "@velella/ebb/purl";
import { exportCle, readCle, readSbom } from "@velella/ebb/sbom";

const [sbom, out = "cle"] = process.argv.slice(2);
if (!sbom) throw new Error("Usage: node export-cle.mjs <sbom.json> [output-directory]");

const components = readSbom(readFileSync(sbom, "utf8")).components.filter(({ purl }) => purl);
const rules = new Map(components.flatMap(({ purl }) => rulesFor(purl)).map((rule) => [rule.id, rule]));
const { documents, skipped } = exportCle([...rules.values()]);

mkdirSync(out, { recursive: true });
const readers = new Map();
for (const document of documents) {
  const file = join(out, `${encodeURIComponent(document.identifier)}.json`);
  const text = `${JSON.stringify(document, null, 2)}\n`;
  writeFileSync(file, text);
  // `source` records where the document came from. Use the HTTPS address you publish it at.
  const source = new URL(encodeURIComponent(document.identifier), "https://example.com/cle/").href;
  readers.set(document.identifier, readCle(text, { source }));
}
console.log(`Wrote ${documents.length} CLE documents to ${out}. Rules without a CLE event: ${skipped}.`);

for (const { purl, version = parsePurl(purl).version } of components) {
  const identifier = purl.split(/[@?#]/u)[0];
  const reader = readers.get(identifier);
  const status = reader && version ? reader.check(identifier, version).status : undefined;
  // CLE carries fewer events than Ebb, so a miss here is not a clean bill of health.
  const answer = !status || status === "ok" || status === "no-data" ? "no matching CLE event" : status;
  console.log(`${identifier} ${version ?? "(no version)"}: ${answer}`);
}
