import { formatPurl } from "../../src/purl.js";
import { versionScheme } from "../../src/vers/index.js";
import { MAVEN_CANDIDATES, MAVEN_COORDINATE } from "./maven-candidates.js";
import { ImporterError } from "./types.js";
import type { DraftRule, Importer, ImporterContext } from "./types.js";

export const MAVEN_CENTRAL = "https://repo1.maven.org/maven2";
const SCANNED_VERSIONS = 10;
const MAX_MESSAGE = 280;

const path = (group: string, artifact: string) => `${MAVEN_CENTRAL}/${group.replace(/\./g, "/")}/${artifact}`;
export const metadataUrl = (group: string, artifact: string) => `${path(group, artifact)}/maven-metadata.xml`;
export const pomUrl = (group: string, artifact: string, version: string) =>
  `${path(group, artifact)}/${version}/${artifact}-${version}.pom`;

interface Relocation {
  group?: string;
  artifact?: string;
  message?: string;
}

const tag = (xml: string, name: string) => new RegExp(`<${name}>\\s*([^<]*?)\\s*</${name}>`).exec(xml)?.[1];

/** The `<relocation>` of a POM, or undefined when it declares none. */
export function relocationOf(pom: string): Relocation | undefined {
  // Keep a separator so a comment cannot join adjacent pieces into a new XML tag.
  const xml = pom.split(/<!--[\s\S]*?-->/g).join(" ");
  const management = /<distributionManagement>([\s\S]*?)<\/distributionManagement>/.exec(xml)?.[1];
  const block = management && /<relocation>([\s\S]*?)<\/relocation>/.exec(management)?.[1];
  if (!block) return undefined;
  const message = tag(block, "message")?.replace(/\s+/g, " ").trim();
  return {
    ...(tag(block, "groupId") ? { group: tag(block, "groupId")! } : {}),
    ...(tag(block, "artifactId") ? { artifact: tag(block, "artifactId")! } : {}),
    ...(message
      ? { message: message.length > MAX_MESSAGE ? `${message.slice(0, MAX_MESSAGE - 1).trimEnd()}…` : message }
      : {}),
  };
}

/** A missing file is a note; any other failure stops the run, so an outage never looks like "nothing moved". */
async function fetchOrMissing(context: ImporterContext, url: string): Promise<string | undefined> {
  try {
    return await context.fetchText(url, { accept: "application/xml,text/xml;q=0.9,*/*;q=0.5" });
  } catch (error) {
    if (error instanceof ImporterError && /HTTP 404/.test(error.message)) return undefined;
    throw error;
  }
}

export function mavenRelocation(candidates: readonly string[] = MAVEN_CANDIDATES, verifySuccessor = false): Importer {
  return {
    id: "java-2",
    ecosystem: "java",
    description: "Maven dependencies whose own POM declares a relocation to new coordinates",
    sources: [{ title: "Maven Central", url: MAVEN_CENTRAL }],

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
        const listed = [...metadata.matchAll(/<version>\s*([^<\s]+)\s*<\/version>/g)].map((match) => match[1]!);
        const newest = tag(metadata, "release") ?? tag(metadata, "latest") ?? [...listed].sort(compare).at(-1);
        if (!newest) {
          notes.push(`${candidate} has no versions in its metadata.`);
          continue;
        }
        const older = [...new Set(listed)].filter((version) => compare(version, newest) < 0);
        const scanned = [newest, ...older.sort(compare).reverse()].slice(0, SCANNED_VERSIONS);
        const purl = formatPurl({ type: "maven", namespace: group, name: artifact });

        // Walk down from the newest version while each POM still declares the same relocation.
        let first: Relocation | undefined;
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
        if (verifySuccessor) {
          const successorMetadata = await fetchOrMissing(context, metadataUrl(targetGroup, targetArtifact));
          const latest = successorMetadata && (tag(successorMetadata, "release") ?? tag(successorMetadata, "latest"));
          const latestPom = latest && (await fetchOrMissing(context, pomUrl(targetGroup, targetArtifact, latest)));
          const move = latestPom ? relocationOf(latestPom) : undefined;
          if (
            !latestPom ||
            (move &&
              ((move.group ?? targetGroup) !== targetGroup || (move.artifact ?? targetArtifact) !== targetArtifact))
          ) {
            notes.push(`${candidate} was skipped: could not verify a current release for ${target}.`);
            continue;
          }
        }
        const range =
          verifySuccessor && compare(lowest, newest) === 0
            ? newest
            : `>=${lowest}${verifySuccessor ? `|<=${newest}` : ""}`;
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
        });
      }
      return { rules, notes, observedPurls };
    },
  };
}

export const mavenRelocationImporter = mavenRelocation();
