import { readFileSync } from "node:fs";
import { supports } from "../../src/compat.js";
import { createEbb } from "../../src/create.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import { parseVers } from "../../src/vers.js";

// Fixed framework panels keep the denominator independent of which runtime matches.
// Each key is a package in the named registry, with one reproducible version.
const panels = [
  [
    "Python",
    "github/python/cpython",
    "python",
    "pypi",
    { django: "6.1.3", fastapi: "0.165.0", flask: "3.1.3", numpy: "2.5.0", pandas: "3.0.0", scipy: "1.18.0" },
  ],
  [
    "Node.js",
    "github/nodejs/node",
    "nodejs",
    "npm",
    {
      "%40angular/core": "22.0.0",
      "%40nestjs/core": "12.0.0",
      express: "5.0.0",
      next: "16.0.0",
      nuxt: "4.7.0",
      vite: "8.0.0",
    },
  ],
  [
    "Java",
    "generic/java",
    "java",
    "maven",
    {
      "io.micronaut/micronaut-core": "5.0.0",
      "io.quarkus/quarkus-core": "4.0.0",
      "jakarta.platform/jakarta.jakartaee-api": "11.0.0",
      "org.springframework.boot/spring-boot": "4.2.0",
    },
  ],
  [
    ".NET",
    "generic/dotnet",
    "dotnet",
    "nuget",
    { "microsoft.aspnetcore.app.ref": "10.0.0", "microsoft.entityframeworkcore": "11.0.0" },
  ],
  ["PHP", "generic/php", "php", "composer", { "laravel/framework": "13.0.0", "symfony/symfony": "8.0.0" }],
  ["Ruby", "github/ruby/ruby", "ruby", "gem", { rails: "8.1.0" }],
] as const;

function ranked(registry: string): [string, string | undefined][] {
  if (registry !== "npm" && registry !== "pypi") return [];
  const file = new URL(`../../../metrics/top-packages/${registry}-2026-12-05.json`, import.meta.url);
  const { packages }: { packages: { name: string; version?: string; rank: number }[] } = JSON.parse(
    readFileSync(file, "utf8"),
  );
  return packages.filter((item) => item.rank <= 10).map((item) => [item.name, item.version]);
}

interface Line {
  purl: string;
  line: string;
  slug: string;
  vers: string;
  ruleId: string | null;
  status: string;
}

export function readinessPages(
  lines: readonly Line[],
  rules: readonly RegistryV2Rule[],
  dataVersion: string,
  asOf: string,
) {
  const { check } = createEbb({ ecosystems: [rules] });
  return panels.flatMap(([name, product, runtime, registry, pins]) => {
    const packages = new Map([...ranked(registry), ...Object.entries(pins)]);
    const runtimePurl = "pkg:generic/" + runtime;
    return lines
      .filter((line) => line.purl === "pkg:" + product && line.status !== "ended")
      .flatMap((line) => {
        const [lower] = parseVers(line.vers).constraints;
        if (lower?.comparator !== ">=") return [];
        const probe = lower.version;
        // Python module removals can outrank the runtime's own lifecycle event.
        const match = check(line.purl, probe, { asOf }).matches.find((m) => m.ruleId === line.ruleId);
        if (match && match.event !== "scheduled") return [];
        const rows = Array.from(packages, ([pkg, version]) => {
          const purl = `pkg:${registry}/${pkg}`;
          const result = version ? supports(purl, version, runtimePurl, probe) : { status: "unknown" as const };
          return {
            purl,
            version: version ?? null,
            status: result.status,
            ...(result.status === "unknown" ? {} : { kind: result.row.kind, url: result.row.source.url }),
          };
        });
        const total = rows.length;
        const count = (status: string) => rows.filter((row) => row.status === status).length;
        const supported = count("supported"),
          unsupported = count("not-supported"),
          unknown = count("unknown");
        const percentage = ((100 * supported) / total).toFixed(1) + "%";
        const title = `${name} ${line.line} package readiness`;
        const summary = `${supported} of ${total} packages (${percentage}) support ${name} ${probe}. ${unsupported} exclude it and ${unknown} are unknown.`;
        const table = [
          "| Package | Version | Support | Evidence |",
          "| --- | --- | --- | --- |",
          ...rows.map(
            (row) =>
              `| \`${row.purl}\` | ${row.version ?? "Unrecorded"} | ${row.status} | ${row.url ? `[${row.kind}](${row.url})` : "—"} |`,
          ),
          "",
          `[Runtime lifecycle and sources](/release-lines/${line.slug}/)`,
        ].join("\n");
        return [
          {
            id: runtime + "-" + line.line.replaceAll(".", "-"),
            title,
            summary,
            dataVersion,
            asOf,
            runtimePurl,
            probe,
            rows,
            total,
            supported,
            unsupported,
            unknown,
            percentage,
            table,
          },
        ];
      });
  });
}
