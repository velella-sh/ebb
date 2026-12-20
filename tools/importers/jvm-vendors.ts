import { isIsoDate, type LifecycleEvent } from "../../src/registry.js";
import { evidenceDates } from "../sources/source-date.js";
import { pageText } from "../vendor-drift/content.js";
import { locate, tableLabels } from "../vendor-drift/extract.js";
import { isoDate } from "./canonical.js";
import { monthEnd } from "./managed-calendars.js";
import type { DraftRule, Importer } from "./types.js";
import { vendorLineRule } from "./vendor-lines.js";

const oracleRoadmap = "https://www.oracle.com/java/technologies/java-se-support-roadmap.html";

export const jvmPolicies = {
  temurin: ["Eclipse Temurin", "pkg:generic/eclipse-temurin", "https://adoptium.net/support/"],
  corretto: ["Amazon Corretto", "pkg:generic/amazon-corretto", "https://aws.amazon.com/corretto/faqs/"],
  zulu: ["Azul Zulu (Azul Core)", "pkg:generic/azul-zulu", "https://www.azul.com/products/azul-support-roadmap/"],
  microsoft: [
    "Microsoft Build of OpenJDK",
    "pkg:generic/microsoft-build-of-openjdk",
    "https://learn.microsoft.com/en-us/java/openjdk/support",
  ],
  oracle: ["Oracle JDK", "pkg:generic/oracle-jdk", oracleRoadmap],
  graalvm: ["Oracle GraalVM in Java SE products", "pkg:generic/oracle-graalvm/java-se", oracleRoadmap],
  liberica: ["BellSoft Liberica JDK", "pkg:generic/bellsoft-liberica", "https://bell-sw.com/support/"],
  semeru: [
    "IBM Semeru Runtimes",
    "pkg:generic/ibm-semeru-runtime",
    "https://www.ibm.com/support/pages/semeru-runtimes-support/",
  ],
  redhat: ["Red Hat build of OpenJDK", "pkg:generic/redhat-build-of-openjdk", "https://access.redhat.com/kb/1299013"],
  kotlin: [
    "Kotlin JVM standard library",
    "pkg:maven/org.jetbrains.kotlin/kotlin-stdlib",
    "https://kotlinlang.org/docs/releases.html",
  ],
  gradle: ["Gradle", "pkg:github/gradle/gradle", "https://gradle.org/releases/"],
  maven: ["Apache Maven", "pkg:maven/org.apache.maven/maven", "https://maven.apache.org/docs/history.html"],
} as const;

export type JvmPolicy = keyof typeof jvmPolicies;
export const jvmPolicyIds = Object.keys(jvmPolicies) as JvmPolicy[];

const month = String.raw`[A-Za-z]+ \d{4}`;
const monthCell = new RegExp(`^(${month})(?: \\(\\d+(?:\\.\\d+)? (?:yrs|mo)\\))?$`, "u");
const dateCell = /^(?:[A-Za-z]+ \d{1,2}, \d{4}|\d{1,2} [A-Za-z]+ \d{4})$/u;
export const oracleJdkMigration =
  "Customers are encouraged to transition to the Oracle JDK for all Java related workloads.";

function sourceMetadata(url: string): Pick<DraftRule, "singleSource" | "noSuccessor"> {
  return {
    singleSource: {
      reason: "sole-publisher",
      note: "The maintainer publishes the lifecycle of this distribution or tool.",
    },
    noSuccessor: { reason: "vendor-names-none", source: url },
  };
}

function tableDates(body: string, lineHeader: string, dateHeader: string, linePattern: RegExp) {
  body = body.replace(
    /(<thead\b[^>]*>\s*)<tr\b[^>]*>((?:(?!<\/tr>)[^])*)<\/tr>/giu,
    (row, start: string, cells: string) => (/<th\b[^>]*\bcolspan=/iu.test(cells) ? start : row),
  );
  const selector = { kind: "html-table" as const, lineHeader, dateHeader };
  const labels = tableLabels(body, lineHeader, dateHeader);
  const targets = labels.filter((line) => linePattern.test(line)).map((line) => ({ ruleId: line, line }));
  return locate(body, { ...selector, targets }).flatMap((match) => {
    if (!("block" in match) || match.dates?.length !== 1) return [];
    const cell = match.block
      .slice(match.block.lastIndexOf(` | ${dateHeader}: `) + dateHeader.length + 5)
      .replace(/\*+$/u, "")
      .trim();
    const value = monthCell.exec(cell)?.[1] ?? (dateCell.test(cell) ? cell : undefined);
    const line = linePattern.exec(match.target.line)?.[1];
    return value && line ? [[line, value] as const] : [];
  });
}

function matchedDates(text: string, pattern: RegExp) {
  const rows = [...text.matchAll(pattern)].map(([, line, date]) => [line!, date!] as const);
  // A repeated line can be a changed layout or a second support channel. Leave it for review.
  return rows.filter(([line]) => rows.filter(([candidate]) => candidate === line).length === 1);
}

function datedRule(
  policy: JvmPolicy,
  line: string,
  value: string,
  phase: string,
  event: LifecycleEvent,
  today: string,
) {
  const [name, purl, url] = jvmPolicies[policy];
  const [date] = evidenceDates(value.replace(/^Sept /u, "Sep "));
  if (!date) return [];
  const deadline = date.precision === "month" ? monthEnd(date.text) : date.iso;
  if (!isIsoDate(deadline)) return [];
  const source = { title: `${name} support policy`, url };
  const rule = vendorLineRule("java", purl, `java.jvm.${policy}.${line}`, name, line, deadline, today, source, event);
  return [
    {
      ...rule,
      vers: purl.startsWith("pkg:maven/")
        ? rule.vers.replace("vers:semver/", "vers:maven/") + "-alpha"
        : rule.vers + "-0",
      ...(date.precision === "month" ? { endOfLifeMonth: date.iso } : {}),
      title: `${name} ${line} ${phase}`,
      summary: `${source.title} gives ${value} for ${phase} on release line ${line}.`,
      ...sourceMetadata(url),
    },
  ];
}

function undatedRule(
  policy: JvmPolicy,
  line: string,
  vers: string,
  event: LifecycleEvent,
  summary: string,
  today: string,
): DraftRule {
  const [name, purl, url] = jvmPolicies[policy];
  return {
    id: `java.jvm.${policy}.${line}`,
    ecosystem: "java",
    purl,
    vers,
    event,
    severity: "high",
    title: `${name} ${line.replace("through-", "through ")} ${event.replaceAll("-", " ")}`,
    summary,
    sources: [{ title: `${name} support policy`, url }],
    ...sourceMetadata(url),
    noDeadline: { reason: "vendor-gives-no-date", source: url, checkedAt: today },
  };
}

/** Read the product's own lifecycle phase. Earliest support floors and release dates do not end support. */
export function jvmPolicyDrafts(policy: JvmPolicy, body: string, today: string): DraftRule[] {
  const text = pageText(body);
  const dated = (
    rows: readonly (readonly [string, string])[],
    phase: string,
    event: LifecycleEvent = "end-of-support",
  ) => rows.flatMap(([line, date]) => datedRule(policy, line, date, phase, event, today));
  switch (policy) {
    case "temurin":
      return dated(tableDates(body, "Java Version", "End of Availability [1]", /^Java (\d+)$/u), "end of availability");
    case "corretto": {
      const calendar =
        /What is Corretto's support calendar\?(.+?)What should I do if I need help with Corretto\?/u.exec(text)?.[1] ??
        "";
      const rows = matchedDates(
        calendar,
        new RegExp(
          String.raw`Corretto (\d+) \((?:LTS|FR)\) GA Date: [A-Za-z]+ \d{1,2}, \d{4} Last Planned Update: ${month} End of Life: (${month})\b`,
          "gu",
        ),
      );
      return dated(rows, "end of life", "end-of-life");
    }
    case "zulu":
      const table =
        /<table\b[^>]*>(?:(?!<\/table>)[^])*?End of Commercial Support[^]*?<\/table>/iu.exec(body)?.[0] ?? "";
      const released = tableDates(table, "Java SE Release", "Java SE GA Date", /^Java (\d+)$/u)
        .filter(([, ga]) => (monthEnd(ga.replace(/^Sept /u, "Sep ")) ?? "9999") <= today)
        .map(([line]) => line);
      return dated(
        tableDates(table, "Java SE Release", "Azul Core", /^Java (\d+)$/u).filter(([line]) => released.includes(line)),
        "end of commercial support",
      );
    case "microsoft":
      return [];
    case "oracle": {
      const lts = /^(\d+) \(LTS\)\**$/u;
      const feature = /^(\d+) \(non-LTS\)\**$/u;
      const published = /^(\d+) \((?:non-)?LTS\)\**$/u;
      const released = tableDates(body, "Release", "GA Date", published)
        .filter(([, ga]) => (monthEnd(ga) ?? "9999") <= today)
        .map(([line]) => line);
      const premier = (pattern: RegExp) =>
        tableDates(body, "Release", "Premier Support Until", pattern).filter(([line]) => released.includes(line));
      return [
        ...dated(premier(lts), "end of Premier Support", "end-of-active-support"),
        ...dated(premier(feature), "end of Premier Support"),
      ];
    }
    case "graalvm": {
      const line =
        /End of support for GraalVM in Java SE Products GraalVM for JDK (\d+) was the final version of GraalVM licensed and supported as part of Oracle Java SE Products\./u.exec(
          text,
        )?.[1];
      if (!line) return [];
      const rule = undatedRule(
        policy,
        line,
        `vers:semver/>=${line}.0.0|<${Number(line) + 1}.0.0-0`,
        "end-of-support",
        "Oracle identifies this JDK line as the final GraalVM included in Java SE products. Entitled customers can still obtain previous updates through My Oracle Support.",
        today,
      );
      if (text.includes(oracleJdkMigration)) {
        delete rule.noSuccessor;
        rule.replacement = "Oracle JDK";
        rule.replacements = [{ purl: jvmPolicies.oracle[1], name: "Oracle JDK", kind: "successor" }];
      }
      return [rule];
    }
    case "liberica": {
      const calendar =
        /END OF COMMERCIAL SUPPORT ORACLE JAVA SE LIBERICA JDK (.+?) Key Benefits/iu.exec(text)?.[1] ?? "";
      const rows = [
        ...calendar
          .trim()
          .matchAll(
            new RegExp(String.raw`\bJDK (\d+) (${month}) (?:TBA|${month}) ${month} (${month})(?= JDK |$)`, "gu"),
          ),
      ];
      return dated(
        rows.flatMap(([, line, ga, end]) => {
          const released = monthEnd(ga);
          const cutoff = monthEnd(end);
          return released && cutoff && released <= today && cutoff >= released ? [[line!, end!] as const] : [];
        }),
        "end of commercial support",
      );
    }
    case "semeru":
      return dated(tableDates(body, "IBM Semeru Runtimes version", "EoA 2", /^(\d+)$/u), "end of availability");
    case "redhat": {
      const table =
        [...body.matchAll(/<table\b[^]*?<\/table>/giu)].find(([html]) =>
          pageText(html).startsWith("Supported RHEL Versions End of Full Support End of ELS-1"),
        )?.[0] ?? "";
      const line = /^OpenJDK (\d+)(?: \(1\.\d+\))?$/u;
      const extended = tableDates(table, "", "End of ELS-1", line);
      return [
        ...dated(extended, "end of Extended Life Cycle Support", "end-of-extended-support"),
        ...dated(
          tableDates(table, "", "End of Full Support", line).filter(
            ([version]) => !extended.some(([supported]) => supported === version),
          ),
          "end of full support",
        ),
      ];
    }
    case "kotlin":
      if (!text.includes("standard library for the JVM")) return [];
      return dated(
        tableDates(body, "Kotlin release line", "End of support", /^(\d+\.\d+)$/u),
        "end of JVM library security support",
      );
    case "gradle": {
      const major = /Gradle (\d+) and older End of life/u.exec(text)?.[1];
      return major
        ? [
            undatedRule(
              policy,
              `through-${major}`,
              `vers:semver/<${Number(major) + 1}.0.0-0`,
              "end-of-life",
              "Gradle lists this major and earlier releases as end of life for open-source fixes. Subscription coverage has its own policy.",
              today,
            ),
          ]
        : [];
    }
    case "maven": {
      const cutoff =
        /Maven (\d+\.\d+\.\d+) and before has now reached its end of life and is no longer supported in any way/u.exec(
          text,
        )?.[1];
      return cutoff
        ? [
            undatedRule(
              policy,
              `through-${cutoff}`,
              `vers:maven/<=${cutoff}`,
              "end-of-life",
              "Apache Maven's release history marks this version and earlier versions end of life.",
              today,
            ),
          ]
        : [];
    }
  }
}

const sources = [
  ...new Map(
    Object.values(jvmPolicies).map(([name, , url]) => [url, { url, title: `${name} support policy` }]),
  ).values(),
];

export const jvmVendorImporter: Importer = {
  id: "jvm-vendors",
  ecosystem: "java",
  description: "Distribution-specific JDK and JVM tool support policies",
  sources,
  async import(context) {
    const captures = new Map(
      await Promise.all(sources.map(async ({ url }) => [url, await context.fetchText(url)] as const)),
    );
    const today = isoDate(context.now);
    const drafts = jvmPolicyIds.map((id) => ({
      id,
      rules: jvmPolicyDrafts(id, captures.get(jvmPolicies[id][2])!, today),
    }));
    return {
      rules: drafts.flatMap(({ rules }) => rules),
      notes: drafts
        .filter(({ rules }) => !rules.length)
        .map(({ id }) =>
          id === "microsoft"
            ? "Microsoft reports earliest end-of-support targets. No fixed cutoff was published."
            : `No unambiguous JVM lifecycle claims for ${jvmPolicies[id][0]}.`,
        ),
    };
  },
};
