import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const example = "examples/cyclonedx";
const config = `${example}/osv-scanner.toml`;

test("OSV exceptions identify only real example SBOM components outside the root npm lock", () => {
  const sections = readFileSync(config, "utf8").split("[[IgnoredVulns]]");
  assert.match(sections.shift() ?? "", /^#[^\n]*\s*$/);
  assert.ok(sections.length > 0);
  const bom = JSON.parse(readFileSync(`${example}/bom.json`, "utf8")) as {
    components: { name: string; version: string }[];
  };
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8")) as { packages: Record<string, { name?: string }> };
  const locked = new Set(
    Object.entries(lock.packages).flatMap(([path, value]) => [path.split("node_modules/").at(-1), value.name]),
  );
  const seen = new Set<string>();
  for (const section of sections) {
    const entry =
      /^\s*id = "([A-Z0-9a-z-]+)"\nreason = "examples\/cyclonedx\/bom\.json is example data for ([^"@]+)@([^"@]+)\."\s*$/u.exec(
        section,
      );
    assert.ok(entry?.[1] && entry[2] && entry[3], `Missing OSV example reason in ${config}`);
    const [, id, name, version] = entry;
    assert.ok(bom.components.some((component) => component.name === name && component.version === version));
    assert.ok(!locked.has(name), `OSV exception ${id} applies to a package in the root lockfile`);
    assert.ok(!seen.has(id), `Duplicate OSV exception ${id}`);
    seen.add(id);
  }
  assert.deepEqual(readdirSync(example).sort(), ["README.md", "bom.json", "check-sbom.ts", "osv-scanner.toml"]);
});
