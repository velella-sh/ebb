import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { osvLines } from "../src/data-update/osv-lines.js";
import { packageTarball } from "./package-tarball.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const repoRoot = resolve(".");

const services = [
  ["aws-documentdb", "3.6", "2029-03-30"],
  ["aws-msk", "3.7.2", "2026-09-01"],
  ["aws-mq/activemq", "5.18.2", "2027-03-15"],
  ["aws-mq/rabbitmq", "3.13.2", "2027-06-15"],
  ["aws-neptune", "1.4.6.1", "2027-03-06"],
  ["aws-opensearch/opensearch", "2.15", "2027-11-07"],
  ["aws-glue/spark", "2.0", "2026-04-01"],
  ["heroku-postgres", "15", "2027-02-28"],
  ["azure-database-postgresql", "15.2.0", "2027-11-11"],
  ["azure-database-mysql", "8.0.32", "2027-01-31"],
  ["google-cloud-sql-postgresql", "15.2.0", "2031-02-01"],
  ["google-cloud-sql-mysql", "8.0.31", "2029-07-01"],
] as const;

const consumer = `
import { check, supportedVersions } from "@velella/ebb";
import { lookupProduct } from "@velella/ebb/lookup";

const rule = (line, deadline, extra) => ({
  id: "example.eol-" + line,
  ecosystem: "npm",
  purl: "pkg:npm/example",
  vers: "vers:semver/>=" + line + ".0.0|<" + (Number(line) + 1) + ".0.0",
  event: "scheduled-end-of-life",
  title: line,
  summary: line,
  severity: "low",
  deadline,
  ...extra,
  sources: [{ title: "Example", url: "https://example.com/rule" }],
  provenance: { observedAt: "2026-01-01", reviewedAt: "2026-01-01", reviewer: "test", method: "manual" },
});
const lts = rule("20", "2028-04-30", { releaseDate: "2023-04-18", lts: true });
const plain = rule("21", "2030-04-30", { releaseDate: "2023-10-17" });
const legacy = rule("19", "2027-04-30");
const asOf = "2026-12-13";
const rules = [lts, plain, legacy];
const all = supportedVersions("pkg:npm/example", { asOf, rules });
const only = supportedVersions("pkg:npm/example", { asOf, rules, ltsOnly: true });
const none = supportedVersions("pkg:npm/example", { asOf, rules: [plain, legacy], ltsOnly: true });
const found = await lookupProduct("node", "24.0.0");
const verdict = (purl, version) => {
  const result = check(purl, version, { asOf });
  return [result.status, result.matches[0]?.date ?? null, result.matches[0]?.datePrecision ?? null, result.coverage ?? null];
};
const jvm = {
  temurin: verdict("pkg:generic/eclipse-temurin", "27.0.1"),
  temurinLts: verdict("pkg:generic/eclipse-temurin", "17.0.20"),
  temurinEa: verdict("pkg:generic/eclipse-temurin", "28.0.0-ea"),
  corretto: verdict("pkg:generic/amazon-corretto", "27.0.1"),
  zulu: verdict("pkg:generic/azul-zulu", "17.0.20"),
  microsoft: verdict("pkg:generic/microsoft-build-of-openjdk", "17.0.20"),
  oracle: verdict("pkg:generic/oracle-jdk", "17.0.20"),
  graalvm: verdict("pkg:generic/oracle-graalvm/java-se", "24.0.2"),
  graalvmCommunity: verdict("pkg:github/graalvm/graalvm-ce-builds", "24.0.2"),
  liberica: verdict("pkg:generic/bellsoft-liberica", "17.0.20"),
  semeru: verdict("pkg:generic/ibm-semeru-runtime", "17.0.20"),
  redhat: verdict("pkg:generic/redhat-build-of-openjdk", "17.0.20"),
  kotlin: verdict("pkg:maven/org.jetbrains.kotlin/kotlin-stdlib", "2.4.21"),
  kotlinPreview: verdict("pkg:maven/org.jetbrains.kotlin/kotlin-stdlib", "2.6.0-Beta1"),
  gradle: verdict("pkg:github/gradle/gradle", "7.6.6"),
  gradleNext: verdict("pkg:github/gradle/gradle", "8.0.0-rc.1"),
  maven: verdict("pkg:maven/org.apache.maven/maven", "3.8.9"),
  mavenNext: verdict("pkg:maven/org.apache.maven/maven", "3.9.16"),
  correttoImage: verdict("pkg:docker/library/amazoncorretto", "27-al2023"),
  temurinImage: verdict("pkg:docker/library/eclipse-temurin", "27-jdk-alpine"),
  zuluImage: verdict("pkg:docker/library/azul-zulu", "17-jdk-alpine"),
  wrongImageTag: verdict("pkg:docker/library/amazoncorretto", "27-jdk-almalinux"),
};

console.log(JSON.stringify({
  osv: ${JSON.stringify(osvLines.map((row) => row.vers.split(">=")[1]!.split("|")[0]))}.map(version=>check("pkg:generic/golang",version).matches[0].unpatchedAfterEol),
  unknown:check("pkg:generic/golang","1.20.1").matches[0].unpatchedAfterEol,
  jvm,
  services: ${JSON.stringify(services)}.map(([name,version,date]) =>
    check("pkg:generic/"+name,version,{asOf}).matches.find(m=>m.date===date)?.ruleId),
  ltsLine: all.lines.find((line) => line.id === "20.x"),
  plainLine: all.lines.find((line) => line.id === "21.x"),
  legacyLine: all.lines.find((line) => line.id === "19.x"),
  recommendation: all.recommendation,
  ltsRecommendation: only.recommendation,
  noneRecommendation: none.recommendation,
  noneReason: none.reason,
  lookupFinding: found.findings.map((finding) => Object.keys(finding)).length > 0,
  legacyStatus: check("pkg:generic/nodejs", "18.20.4").status,
}));
`;

describe("packed package exposes runtime release lines", () => {
  it("answers both public entry points from a clean consumer", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-lines-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({ name: "ebb-runtime-lines-consumer", version: "1.0.0", private: true, type: "module" }),
      );
      execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      const manifest = JSON.parse(readFileSync(join(app, "node_modules", "@velella", "ebb", "package.json"), "utf8"));
      assert.equal(manifest.engines.node, ">=22");
      writeFileSync(join(app, "consumer.mjs"), consumer);
      const out = JSON.parse(
        execFileSync(process.execPath, ["consumer.mjs"], { cwd: app, encoding: "utf8" }),
      ) as Record<string, any>;

      assert.deepEqual(
        out.osv,
        osvLines.map(({ ids, observedAt }) => ({
          count: ids.length,
          observedAt,
          source: "Go Vulnerability Database via OSV",
          advisories: ids.map((id) => ({ id, url: "https://osv.dev/vulnerability/" + id })),
        })),
      );
      assert.ok(!("unknown" in out));

      const upcoming = (format: string) =>
        execFileSync(
          process.execPath,
          [
            join(app, "node_modules/@velella/ebb", manifest.bin.ebb),
            "upcoming",
            "--ecosystem",
            "database",
            "--as-of",
            "2026-01-01",
            "--within",
            "2000d",
            "--format",
            format,
          ],
          { cwd: app, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 },
        );
      const { items } = JSON.parse(upcoming("json"));
      const events = upcoming("ical").replaceAll("\r\n ", "").split("BEGIN:VEVENT");
      for (const [index, [name, , date]] of services.entries()) {
        const id = out.services[index];
        assert.ok(id, name);
        assert.ok(
          items.some((item: { ruleId: string; deadline: string }) => item.ruleId === id && item.deadline === date),
          id,
        );
        assert.ok(
          events.some(
            (event) =>
              event.includes("UID:" + id + "@velella.sh") &&
              event.includes("DTSTART;VALUE=DATE:" + date.replaceAll("-", "")),
          ),
          id,
        );
      }
      assert.equal(out.ltsLine.lts, true);
      assert.equal(out.ltsLine.releaseDate, "2023-04-18");
      assert.equal(out.plainLine.releaseDate, "2023-10-17");
      assert.equal("lts" in out.plainLine, false);
      assert.equal("lts" in out.legacyLine || "releaseDate" in out.legacyLine, false);
      assert.equal(out.recommendation.lineId, "21.x");
      assert.equal(out.ltsRecommendation.lineId, "20.x");
      assert.equal(out.noneRecommendation, null);
      assert.match(out.noneReason, /long-term support/);
      assert.equal(out.lookupFinding, true);
      assert.equal(out.legacyStatus, "end-of-life");
      assert.deepEqual(out.jvm, {
        temurin: ["scheduled", "2027-03-31", "month", null],
        temurinLts: ["ok", null, null, null],
        temurinEa: ["ok", null, null, null],
        corretto: ["scheduled", "2027-04-30", "month", null],
        zulu: ["scheduled", "2029-09-30", "month", null],
        microsoft: ["no-data", null, null, "none"],
        oracle: ["scheduled", "2026-09-30", "month", null],
        graalvm: ["unsupported", null, null, null],
        graalvmCommunity: ["no-data", null, null, "none"],
        liberica: ["scheduled", "2030-03-31", "month", null],
        semeru: ["scheduled", "2029-01-31", null, null],
        redhat: ["scheduled", "2029-01-31", null, null],
        kotlin: ["scheduled", "2027-12-03", null, null],
        kotlinPreview: ["ok", null, null, null],
        gradle: ["end-of-life", null, null, null],
        gradleNext: ["ok", null, null, null],
        maven: ["end-of-life", null, null, null],
        mavenNext: ["ok", null, null, null],
        correttoImage: ["scheduled", "2027-04-30", "month", null],
        temurinImage: ["scheduled", "2027-03-31", "month", null],
        zuluImage: ["scheduled", "2029-09-30", "month", null],
        wrongImageTag: ["ok", null, null, null],
      });
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
