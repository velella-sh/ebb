import { formatPurl } from "../../src/purl.js";
import { versionScheme } from "../../src/vers/index.js";
import { mavenInventory } from "../rule-checks/machine/successor.js";
import { mavenRelocationImporter, metadataUrl, pomUrl, relocationOf } from "./java-2.js";
import { MAVEN_COORDINATE } from "./maven-candidates.js";
import { ImporterError, type DraftRule, type Importer, type ImporterContext } from "./types.js";

const SCANNED_VERSIONS = 10;

/** A missing file is a note; any other failure stops the run, so an outage never looks like "nothing moved". */
async function fetchOrMissing(context: ImporterContext, url: string): Promise<string | undefined> {
  try {
    return await context.fetchText(url, { accept: "application/xml,text/xml;q=0.9,*/*;q=0.5" });
  } catch (error) {
    if (error instanceof ImporterError && /HTTP 404/.test(error.message)) return undefined;
    throw error;
  }
}

export function rankedMavenImporter(candidates: readonly string[]): Importer {
  return {
    ...mavenRelocationImporter,
    async import(context) {
      const rules: DraftRule[] = [];
      const notes: string[] = [];
      const observedPurls: string[] = [];
      const compare = versionScheme("maven").compare;

      for (const candidate of candidates) {
        const [group, artifact] = candidate.split(":") as [string, string];
        if (candidate.split(":").length !== 2 || !MAVEN_COORDINATE.test(group) || !MAVEN_COORDINATE.test(artifact)) {
          notes.push(`${candidate} was skipped: its coordinates are invalid.`);
          continue;
        }
        const metadata = await fetchOrMissing(context, metadataUrl(group, artifact));
        if (metadata === undefined) {
          notes.push(`${candidate} was not found on Maven Central.`);
          continue;
        }
        const { release, versions } = mavenInventory(metadata, group, artifact);
        const newest = release ?? [...versions].sort(compare).at(-1);
        if (!newest) {
          notes.push(`${candidate} has no versions in its metadata.`);
          continue;
        }
        const older = [...new Set(versions)].filter((version) => compare(version, newest) < 0);
        const scanned = [newest, ...older.sort(compare).reverse()].slice(0, SCANNED_VERSIONS);
        const purl = formatPurl({ type: "maven", namespace: group, name: artifact });

        // Walk down from the newest version while each POM still declares the same relocation.
        let first: ReturnType<typeof relocationOf> | undefined;
        let lowest: string | undefined;
        const url = pomUrl(group, artifact, newest);
        let newestObserved = false;
        for (const version of scanned) {
          const pom = await fetchOrMissing(context, pomUrl(group, artifact, version));
          if (version === newest) newestObserved = pom !== undefined;
          const relocation = pom === undefined ? undefined : relocationOf(pom);
          if (!relocation) break;
          if (first && (first.group !== relocation.group || first.artifact !== relocation.artifact)) break;
          first ??= relocation;
          lowest = version;
        }
        if (!first || !lowest) {
          if (newestObserved) observedPurls.push(purl);
          notes.push(`${candidate} ${newest} does not declare a relocation.`);
          continue;
        }
        const targetGroup = first.group ?? group;
        const targetArtifact = first.artifact ?? artifact;
        if (targetGroup === group && targetArtifact === artifact) {
          observedPurls.push(purl);
          notes.push(
            `${candidate} was skipped: its relocation keeps the same coordinates and only changes the version.`,
          );
          continue;
        }

        if (!MAVEN_COORDINATE.test(targetGroup) || !MAVEN_COORDINATE.test(targetArtifact)) {
          notes.push(`${candidate} was skipped: its relocation target has invalid coordinates.`);
          continue;
        }
        const target = `${targetGroup}:${targetArtifact}`;
        const successorMetadata = await fetchOrMissing(context, metadataUrl(targetGroup, targetArtifact));
        const latest = successorMetadata && mavenInventory(successorMetadata, targetGroup, targetArtifact);
        const current = latest && (latest.release ?? latest.versions.sort(compare).at(-1));
        const latestPom = current && (await fetchOrMissing(context, pomUrl(targetGroup, targetArtifact, current)));
        const move = latestPom ? relocationOf(latestPom) : undefined;
        if (
          !latestPom ||
          (move &&
            ((move.group ?? targetGroup) !== targetGroup || (move.artifact ?? targetArtifact) !== targetArtifact))
        ) {
          notes.push(`${candidate} was skipped: could not verify a current release for ${target}.`);
          continue;
        }
        const range = compare(lowest, newest) === 0 ? newest : `>=${lowest}|<=${newest}`;
        observedPurls.push(purl);
        rules.push({
          id: `java.maven.${group}.${artifact}.relocated`,
          ecosystem: "java",
          purl,
          vers: `vers:maven/${range}`,
          event: "deprecated",
          title: `${candidate} has moved to ${target}`,
          summary: `The POM of ${candidate} ${newest} declares a relocation to ${target}.${first.message ? ` Its message says: "${first.message}"` : ""}`,
          severity: "medium",
          replacement: target,
          replacements: [
            {
              purl: formatPurl({ type: "maven", namespace: targetGroup, name: targetArtifact }),
              name: target,
              kind: "successor",
            },
          ],
          sources: [{ title: `${candidate} ${newest} POM on Maven Central`, url }],
          noDeadline: {
            reason: "vendor-gives-no-date",
            source: url,
            checkedAt: context.now.toISOString().slice(0, 10),
          },
        });
      }
      return { rules, notes, observedPurls };
    },
  };
}
