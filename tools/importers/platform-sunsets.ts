import { evidenceDates } from "../sources/source-date.js";
import { pageText } from "../vendor-drift/content.js";
import { isoDate } from "./canonical.js";
import type { DraftRule, Importer } from "./types.js";

type Target = {
  id: string;
  purl: string;
  vers: string;
  name: string;
  notice: RegExp;
  successor: string;
  replacement: string;
  successorVers?: string;
  deprecated?: boolean;
};
type Feed = {
  ecosystem: string;
  source: { title: string; url: string };
  targets: Target[];
  section?: (text: string) => string;
};

export const platforms: Record<string, Feed> = {
  "platform-aws-js": {
    ecosystem: "npm",
    source: {
      title: "AWS SDK for JavaScript v2",
      url: "https://raw.githubusercontent.com/aws/aws-sdk-js/master/README.md",
    },
    targets: [
      {
        id: "npm.package.aws-sdk.end-of-support-2",
        purl: "pkg:npm/aws-sdk",
        vers: "vers:npm/>=2.0.0|<3.0.0-0",
        name: "AWS SDK for JavaScript v2",
        notice:
          /The AWS SDK for JavaScript v2 has reached \[end-of-support\]\[v2-end-of-support\] on \*\*([A-Za-z]+ \d+, \d{4})\*\*\..{0,300}We recommend that you migrate to \[AWS SDK for JavaScript v3\]/gu,
        successor: "pkg:github/aws/aws-sdk-js-v3",
        replacement: "AWS SDK for JavaScript v3",
      },
    ],
  },
  "platform-aws-java": {
    ecosystem: "java",
    source: {
      title: "AWS SDK for Java 1.x",
      url: "https://raw.githubusercontent.com/aws/aws-sdk-java/master/README.md",
    },
    targets: [
      "aws-java-sdk",
      "aws-java-sdk-bom",
      "aws-java-sdk-core",
      "aws-java-sdk-s3",
      "aws-java-sdk-ec2",
      "aws-java-sdk-dynamodb",
    ].map((artifact) => ({
      id: "java." + artifact + ".end-of-support-1",
      purl: "pkg:maven/com.amazonaws/" + artifact,
      vers: "vers:maven/>=1.0.0|<2.0.0",
      name: "AWS SDK for Java 1.x (" + artifact + ")",
      notice:
        /The AWS SDK for Java 1\.x reached end-of-support on ([A-Za-z]+ \d+, \d{4})\].{0,350}We recommend that you \[migrate to the AWS SDK for Java 2\.x\]/gu,
      successor: "pkg:github/aws/aws-sdk-java-v2",
      replacement: "AWS SDK for Java 2.x",
    })),
  },
  "platform-azure-servicebus": {
    ecosystem: "java",
    source: {
      title: "Microsoft Service Bus library retirement",
      url: "https://learn.microsoft.com/en-us/azure/service-bus-messaging/service-bus-amqp-dotnet",
    },
    targets: [
      {
        id: "java.azure-servicebus.end-of-support",
        purl: "pkg:maven/com.microsoft.azure/azure-servicebus",
        vers: "vers:maven/*",
        name: "Azure Service Bus for Java (com.microsoft.azure)",
        notice:
          /and com\.microsoft\.azure\.servicebus were retired on ([A-Za-z]+ \d+, \d{4})\. They no longer receive official support.{0,300}com\.azure:azure-messaging-servicebus for Java.{0,160}com\.microsoft\.azure:azure-servicebus/gu,
        successor: "pkg:maven/com.azure/azure-messaging-servicebus",
        replacement: "com.azure:azure-messaging-servicebus",
      },
    ],
  },
  "platform-google-genai": {
    ecosystem: "npm",
    source: {
      title: "Google Gemini API legacy libraries and migration",
      url: "https://aistudio.google.com/docs/libraries",
    },
    targets: [
      {
        id: "npm.package.google-generativeai.deprecated",
        purl: "pkg:npm/%40google/generativeai",
        vers: "vers:npm/*",
        name: "@google/generativeai",
        deprecated: true,
        notice:
          /The legacy libraries .{0,200}and are deprecated as of ([A-Za-z]+ \d+(?:th|st|nd|rd)?, \d{4})\..{0,650}JavaScript\/TypeScript.{0,15}@google\/generativeai.{0,115}Not actively maintained.{0,12}@google\/genai\b/gu,
        successor: "pkg:npm/%40google/genai",
        replacement: "@google/genai",
      },
    ],
  },
  "platform-github-rest": {
    ecosystem: "infrastructure",
    source: {
      title: "GitHub REST API versions",
      url: "https://docs.github.com/en/rest/about-the-rest-api/api-versions",
    },
    targets: [
      {
        id: "infrastructure.github-rest-api.2022-11-28",
        purl: "pkg:generic/github-rest-api",
        vers: "vers:lexicographic/2022-11-28",
        name: "GitHub REST API 2022-11-28",
        notice: /API version End of support date 2026-03-10 Not yet scheduled 2022-11-28 ([A-Za-z]+ \d+, \d{4})\b/gu,
        successor: "pkg:generic/github-rest-api",
        replacement: "GitHub REST API 2026-03-10",
        successorVers: "vers:lexicographic/2026-03-10",
      },
    ],
  },
  "platform-ad-manager": {
    ecosystem: "infrastructure",
    source: {
      title: "Google Ad Manager SOAP API deprecation schedule",
      url: "https://developers.google.com/ad-manager/api/soap/deprecation",
    },
    section(text) {
      const header = "Ad Manager SOAP API deprecation and sunset schedule: API version Deprecation Sunset ";
      const sections = text.split(header);
      if (
        sections.length !== 2 ||
        !text.includes("To migrate to the Ad Manager API , see the Ad Manager API migration guide")
      )
        return "";
      return sections[1]!.split("You can download")[0]!;
    },
    targets: ["v202602", "v202605", "v202608"].map((version) => ({
      id: "infrastructure.google-ad-manager-soap." + version,
      purl: "pkg:generic/google-ad-manager-soap-api",
      vers: "vers:lexicographic/" + version,
      name: "Google Ad Manager SOAP API " + version,
      notice: new RegExp("\\b" + version + " [A-Za-z]+ \\d+, \\d{4} ([A-Za-z]+ \\d+, \\d{4})\\b", "gu"),
      successor: "pkg:generic/google-ad-manager-api",
      replacement: "Google Ad Manager API",
    })),
  },
};

export function platformDrafts(feed: Feed, body: string, today: string) {
  let text = pageText(body);
  if (feed.section) text = feed.section(text);
  const rules: DraftRule[] = [];
  const notes: string[] = [];
  for (const target of feed.targets) {
    const matches = [...text.matchAll(target.notice)];
    const day = matches.length === 1 ? evidenceDates(matches[0]![1]!)[0] : undefined;
    if (day?.precision !== "day" || day.text !== matches[0]![1]) {
      notes.push(target.id + " needs one dated vendor notice and a migration target.");
      continue;
    }
    const scheduled = day.iso >= today;
    const event = scheduled ? "scheduled-end-of-life" : target.deprecated ? "deprecated" : "end-of-support";
    const label = target.deprecated ? "deprecation" : "end of support";
    rules.push({
      id: target.id,
      ecosystem: feed.ecosystem,
      purl: target.purl,
      vers: target.vers,
      event,
      deadline: day.iso,
      title: target.name + " " + label,
      summary: feed.source.title + " gives " + day.iso + " as the " + label + " date for " + target.name + ".",
      severity: scheduled ? "low" : target.deprecated ? "medium" : "high",
      replacement: target.replacement,
      replacements: [
        {
          purl: target.successor,
          name: target.replacement,
          kind: target.successorVers ? "upgrade" : "successor",
          ...(target.successorVers ? { vers: target.successorVers } : {}),
        },
      ],
      sources: [feed.source],
      singleSource: {
        reason: "sole-publisher",
        note: "The provider publishes the lifecycle and migration notice for this product.",
      },
    });
  }
  return { rules, notes };
}

export const platformImporters = Object.entries(platforms).map(
  ([id, feed]): Importer => ({
    id,
    ecosystem: feed.ecosystem,
    description: feed.source.title,
    sources: [feed.source],
    async import(context) {
      return platformDrafts(feed, await context.fetchText(feed.source.url), isoDate(context.now));
    },
  }),
);
