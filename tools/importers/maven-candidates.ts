import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { isIsoDate } from "../../src/registry.js";

/**
 * Maven coordinates (`groupId:artifactId`) the `java-2` importer checks for a relocation.
 *
 * Maven Central has no list of relocated artifacts: a maintainer declares a relocation in the POM of
 * the artifact itself. The importer reads each candidate's newest POMs, so add a coordinate here when a
 * dependency is known to have moved. A candidate whose newest POM has no relocation produces no rule and
 * is named in the importer's notes, so it can be removed. Keep the list sorted.
 */
export const MAVEN_CANDIDATES: readonly string[] = [
  "mysql:mysql-connector-java",
  "org.hibernate:hibernate-entitymanager",
  "org.slf4j:slf4j-log4j12",
  "xml-apis:xml-apis",
];

export const MAVEN_TOP_PATH = "tools/importers/selection/maven-top.json";
export const MAVEN_COORDINATE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;

export async function readMavenSelection(path = MAVEN_TOP_PATH) {
  type Row = [rank: number, coordinate: string, dependents: number];
  const snapshot = JSON.parse(await readFile(path, "utf8")) as {
    sourceUrl: string;
    sourceDate: string;
    accessedAt: string;
    sha256: string;
    rows: Row[];
    additional: { sourceUrl: string; rows: Row[] };
  };
  const runsInOrder = (rows: Row[], depth: number) =>
    Array.isArray(rows) &&
    rows.length === depth &&
    new Set(rows.map(([, coordinate]) => coordinate)).size === rows.length &&
    rows.every(([rank, coordinate, count], index) => {
      const parts = coordinate.split(":");
      return (
        rank === index + 1 &&
        parts.length === 2 &&
        parts.every((part) => MAVEN_COORDINATE.test(part)) &&
        Number.isSafeInteger(count) &&
        count >= 1 &&
        (index === 0 || count <= rows[index - 1]![2])
      );
    });
  if (
    snapshot.sourceUrl !== "https://gitranks.com/packages/maven/dependents/1" ||
    snapshot.additional?.sourceUrl !== "https://mvnrepository.com/artifact/org.hibernate?repo=central" ||
    !isIsoDate(snapshot.sourceDate) ||
    !isIsoDate(snapshot.accessedAt) ||
    !runsInOrder(snapshot.rows, 100) ||
    !runsInOrder(snapshot.additional.rows, 2) ||
    createHash("sha256")
      .update(JSON.stringify([snapshot.rows, snapshot.additional]))
      .digest("hex") !== snapshot.sha256
  ) {
    throw new Error(`Invalid Maven selection: ${path}`);
  }
  return snapshot;
}
