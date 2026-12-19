import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { purlToApiPath } from "../../src/api.js";
import { parsePurl } from "../../src/purl.js";
import { manifestComponent } from "../../src/validate/declaration.js";
import { type DeclaredBadgeEntry, declaredBadgeEndpoint, renderDeclaredBadge } from "../docs/declared-badge.js";

function projectPath(component: string): string {
  const purl = parsePurl(component);
  const { type, namespace, name } = purl;
  const packageName = namespace ? `${namespace}/${name}` : name;
  if (
    (type !== "npm" && type !== "pypi") ||
    name === "." ||
    name === ".." ||
    manifestComponent(type, packageName) !== component
  ) {
    throw new Error(`Expected an npm or PyPI component identity, found ${component}`);
  }
  return purlToApiPath(purl).slice(0, -".json".length);
}

/** Write badge assets into a fresh static API output directory from the validated index projection. */
export async function writeDeclaredBadges(outDir: string, entries: readonly DeclaredBadgeEntry[]): Promise<void> {
  const badges = new Map<string, DeclaredBadgeEntry | undefined>([["unknown", undefined]]);
  for (const entry of entries) {
    const path = projectPath(entry.component);
    if (badges.has(path)) throw new Error(`Duplicate declaration badge path: ${path}`);
    badges.set(path, entry);
  }

  const assets = [...badges].map(([path, entry]) => ({
    base: join(outDir, "badges", "declared", path),
    svg: renderDeclaredBadge(entry),
    json: JSON.stringify(declaredBadgeEndpoint(entry), null, 2),
  }));
  for (const { base, svg, json } of assets) {
    await mkdir(dirname(base), { recursive: true });
    await writeFile(`${base}.svg`, svg, "utf8");
    await writeFile(`${base}.json`, `${json}\n`, "utf8");
  }
}
