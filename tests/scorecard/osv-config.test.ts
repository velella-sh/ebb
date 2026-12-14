import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const example = "examples/cyclonedx";
const config = `${example}/osv-scanner.toml`;

test("OSV exceptions identify only real example SBOM components outside the library and Renovate npm locks", () => {
  for (const line of readFileSync("osv-scanner.toml", "utf8").split("\n")) {
    if (line.trim()) assert.ok(line.trimStart().startsWith("#"));
  }
  const sections = readFileSync(config, "utf8").split("[[IgnoredVulns]]");
  assert.match(sections.shift() ?? "", /^#[^\n]*\s*$/);
  assert.ok(sections.length > 0);
  const bom = JSON.parse(readFileSync(`${example}/bom.json`, "utf8")) as {
    components: { name: string; version: string }[];
  };
  const locked = new Set(
    [
      "package-lock.json",
      "tests/renovate/runner/package-lock.json",
      ...readdirSync(".github/npm").map((project) => `.github/npm/${project}/package-lock.json`),
    ].flatMap((file) => {
      const lock = JSON.parse(readFileSync(file, "utf8")) as { packages: Record<string, { name?: string }> };
      return Object.entries(lock.packages).flatMap(([path, value]) => [path.split("node_modules/").at(-1), value.name]);
    }),
  );
  const seen = new Set<string>();
  for (const section of sections) {
    const entry =
      /^\s*id = "([A-Z0-9a-z-]+)"\nreason = "examples\/cyclonedx\/bom\.json is a non-shipped lifecycle fixture for ([^"@]+)@([^"@]+)\."\s*$/u.exec(
        section,
      );
    assert.ok(entry?.[1] && entry[2] && entry[3], `Missing OSV example reason in ${config}`);
    const [, id, name, version] = entry;
    assert.ok(bom.components.some((component) => component.name === name && component.version === version));
    assert.ok(!locked.has(name), `OSV exception ${id} applies to a package in a checked lockfile`);
    assert.ok(!seen.has(id), `Duplicate OSV exception ${id}`);
    seen.add(id);
  }
  assert.deepEqual(readdirSync(example).sort(), ["README.md", "bom.json", "check-sbom.ts", "osv-scanner.toml"]);
});
