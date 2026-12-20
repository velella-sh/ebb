import { isIsoDate, type LifecycleEvent } from "../../src/registry.js";
import { normalizeVers, versContains } from "../../src/vers.js";
import { evidenceDates } from "../sources/source-date.js";
import { pageText } from "../vendor-drift/content.js";
import { isoDate } from "./canonical.js";
import { observedTags } from "./container-tags.js";
import { monthEnd } from "./managed-calendars.js";
import type { DraftRule, Importer } from "./types.js";
import { vendorLineRule } from "./vendor-lines.js";

type Source = DraftRule["sources"][number];
type Line = { line: string; date: string };
type Policy = {
  ecosystem: string;
  product: string;
  name: string;
  purl?: string;
  source: Source;
  phase: string;
  event: LifecycleEvent;
  read: (body: string) => Line[];
};

function rows(body: string) {
  return [...body.matchAll(/<tr\b[^>]*>([^]*?)<\/tr\s*>/giu)].map((row) =>
    [...row[1]!.matchAll(/<t[dh]\b[^>]*>([^]*?)<\/t[dh]\s*>/giu)].map((cell) => pageText(cell[1]!)),
  );
}

function oneLine(line: string, wording: RegExp) {
  return (body: string): Line[] => {
    const date = wording.exec(pageText(body))?.[1];
    return date ? [{ line, date }] : [];
  };
}

function htmlLines(body: string, header: string, read: (cells: string[]) => Line | undefined) {
  const table = [...body.matchAll(/<table\b[^>]*>([^]*?)<\/table\s*>/giu)]
    .map((match) => rows(match[1]!))
    .find((table) => table.some((cells) => cells.includes(header)));
  return (table ?? []).flatMap((cells) => read(cells) ?? []);
}

const lifecycle = (title: string, url: string): Source => ({ title, url });
const tomcat = (line: string, page: string, wording: RegExp, event: LifecycleEvent): Policy => ({
  ecosystem: "java",
  product: "tomcat",
  name: "Apache Tomcat",
  purl: "pkg:maven/org.apache.tomcat/tomcat",
  source: lifecycle(`Apache Tomcat ${line}.x support announcement`, `https://tomcat.apache.org/${page}.html`),
  event,
  phase: event === "end-of-life" ? "end of life" : "end of support",
  read: oneLine(line, wording),
});

const sqlBuilds = lifecycle(
  "Microsoft SQL Server build versions",
  "https://support.microsoft.com/en-us/servicing/sql/kb321185-download-and-install-latest-updates",
);

const policies: Policy[] = [
  {
    ecosystem: "infrastructure",
    product: "apache-http-server",
    name: "Apache HTTP Server",
    source: lifecycle(
      "Apache HTTP Server 2.2 end of life",
      "https://httpd.apache.org/security/vulnerabilities_22.html",
    ),
    event: "end-of-life",
    phase: "end of life",
    read: oneLine("2.2", /Apache httpd 2\.2 is End-of-Life since ([A-Za-z]+ \d{4})/u),
  },
  tomcat("8.5", "tomcat-85-eol", /support for Apache Tomcat 8\.5\.x will end on (\d+ [A-Za-z]+ \d{4})/u, "end-of-life"),
  tomcat(
    "9.0",
    "tomcat-9.0.x-eos",
    /support for Apache Tomcat 9\.0\.x will end on (\d+ [A-Za-z]+ \d{4})/u,
    "end-of-support",
  ),
  tomcat(
    "10.0",
    "tomcat-10.0-eol",
    /support for Apache Tomcat 10\.0\.x ended on (\d+ [A-Za-z]+ \d{4})/u,
    "end-of-life",
  ),
  {
    ecosystem: "infrastructure",
    product: "rabbitmq",
    name: "RabbitMQ",
    source: lifecycle("RabbitMQ Release Information", "https://www.rabbitmq.com/release-information"),
    event: "end-of-support",
    phase: "end of community support",
    read(body) {
      // Match each patch row's own community-support column. Skip a line if its rows disagree.
      const releaseRows = [
        ...body.matchAll(
          /class="release-version\b[^"]*">(\d+\.\d+)\.\d+<\/div>(?:(?!class="release-version\b)[^])*?class="release-eos release-eos-community\b[^"]*">([^<]+)</gu,
        ),
      ];
      const dates = new Map<string, Set<string>>();
      for (const row of releaseRows) {
        const line = row[1]!;
        const values = dates.get(line) ?? new Set<string>();
        values.add(row[2]!.trim());
        dates.set(line, values);
      }
      return [...dates].flatMap(([line, values]) => {
        return values.size === 1 ? [{ line, date: [...values][0]! }] : [];
      });
    },
  },
  {
    ecosystem: "infrastructure",
    product: "keycloak",
    name: "Keycloak",
    source: lifecycle(
      "Keycloak 27 announcement and 26.8 support",
      "https://www.keycloak.org/2026/12/keycloak-27-breaking-changes",
    ),
    event: "end-of-support",
    phase: "end of community support",
    read: oneLine("26.8", /Keycloak 26\.8 will be supported until ([A-Za-z]+ \d+, \d{4})/u),
  },
  {
    ecosystem: "infrastructure",
    product: "hashicorp-vault-enterprise",
    name: "HashiCorp Vault Enterprise",
    source: lifecycle("Vault Enterprise support", "https://developer.hashicorp.com/vault/docs/enterprise/support"),
    event: "end-of-support",
    phase: "end of Enterprise maintenance",
    read(body) {
      const text = pageText(body);
      const current = /(\d+\.\d+)\.x \(LTS\) and (\d+\.\d+)\.x maintenance end ([A-Za-z]+ \d+, \d{4})/u.exec(text);
      const retired = /1\.16\.x APR 2024 MAR 2025 (APR 2026)\b/u.exec(text);
      return [
        ...(current
          ? [
              { line: current[1]!, date: current[3]! },
              { line: current[2]!, date: current[3]! },
            ]
          : []),
        ...(retired ? [{ line: "1.16", date: retired[1]! }] : []),
      ];
    },
  },
  {
    ecosystem: "infrastructure",
    product: "istio",
    name: "Istio",
    source: lifecycle("Istio supported releases", "https://istio.io/latest/docs/releases/supported-releases/"),
    event: "end-of-life",
    phase: "end of life",
    read: (body) =>
      htmlLines(body, "End of Life", ([line, supported, , date]) =>
        /^1\.\d+$/u.test(line ?? "") && supported === "No" && date ? { line: line!, date } : undefined,
      ),
  },
  {
    ecosystem: "infrastructure",
    product: "envoy",
    name: "Envoy Proxy",
    source: lifecycle(
      "Envoy Proxy release process",
      "https://raw.githubusercontent.com/envoyproxy/envoy/main/RELEASES.md",
    ),
    event: "end-of-life",
    phase: "end of life",
    read(body) {
      if (!body.includes("| End of Life |")) return [];
      return [
        ...body.matchAll(
          /^\|\s*(1\.\d+)\.0\s*\|\s*\d{4}\/\d\d\/\d\d\s*\|\s*\d{4}\/\d\d\/\d\d\s*\|[^|]+\|\s*(\d{4}\/\d\d\/\d\d)\s*\|$/gmu,
        ),
      ].map((row) => ({ line: row[1]!, date: row[2]!.replaceAll("/", "-") }));
    },
  },
  {
    ecosystem: "database",
    product: "elasticsearch",
    name: "Elasticsearch",
    source: lifecycle("Elastic Product and Version End of Life Policy", "https://www.elastic.co/support/eol"),
    event: "end-of-support",
    phase: "end of the Elastic Support Term",
    read(body) {
      const table = rows(body);
      const index = table.findIndex((cells) => cells.includes("End of Support Term"));
      const core = table[index + 1];
      const prior = table[index + 2];
      return index >= 0 &&
        core?.[0] === "Core Stack" &&
        core[1]?.startsWith("Elasticsearch ") &&
        core[2] === "8.x" &&
        core[4] &&
        prior?.[0] === "7.17.x" &&
        prior[2]
        ? [
            { line: "8", date: core[4] },
            { line: "7.17", date: prior[2] },
          ]
        : [];
    },
  },
  {
    ecosystem: "database",
    product: "opensearch",
    name: "OpenSearch",
    source: lifecycle("OpenSearch release schedule and maintenance policy", "https://opensearch.org/releases/"),
    event: "end-of-life",
    phase: "end of maintenance",
    read: (body) =>
      htmlLines(body, "Maintenance Window End", ([line, , status, , , date]) =>
        /^\d+$/u.test(line ?? "") && status === "End-of-life" && date ? { line: line!, date } : undefined,
      ),
  },
  {
    ecosystem: "database",
    product: "cassandra",
    name: "Apache Cassandra",
    source: lifecycle(
      "Apache Cassandra 5.0 release and 3.x end of life",
      "https://cassandra.apache.org/_/blog/Apache-Cassandra-5.0-Announcement.html",
    ),
    event: "end-of-life",
    phase: "end of life",
    read(body) {
      const text = pageText(body);
      if (
        !text.includes(
          "we officially announce the end-of-life (EOL) for the 3.x series, including versions 3.0 and 3.11.",
        )
      )
        return [];
      const date = /([A-Za-z]+ \d+, \d{4}) \| The Apache Cassandra Community/u.exec(text)?.[1];
      return date ? ["3.0", "3.11"].map((line) => ({ line, date })) : [];
    },
  },
  {
    ecosystem: "database",
    product: "valkey",
    name: "Valkey",
    source: lifecycle("Valkey releases and versioning", "https://valkey.io/topics/releases/"),
    event: "end-of-support",
    phase: "end of security support",
    read: (body) =>
      htmlLines(body, "Security support end", ([line, , , date]) =>
        /^\d+\.\d+$/u.test(line ?? "") && date ? { line: line!, date } : undefined,
      ),
  },
  {
    ecosystem: "database",
    product: "oracle-database",
    name: "Oracle Database",
    source: lifecycle(
      "Oracle Lifetime Support Policy for Technology Products",
      "https://www.oracle.com/assets/lsp-tech-chart-069290.pdf",
    ),
    event: "end-of-active-support",
    phase: "end of Premier Support",
    read(body) {
      const section = body.split("Oracle Database Releases")[1]?.split("For more detailed information")[0];
      return [
        ...(section?.matchAll(
          /^(18|21)c(?: \(Innovation Release\))?\s+[A-Za-z]+ \d{4}\s+([A-Za-z]+ \d{4})\s+Not Available\s+Indefinite$/gmu,
        ) ?? []),
      ].map((row) => ({ line: row[1]!, date: row[2]! }));
    },
  },
  ...[2014, 2016, 2017, 2019, 2022, 2025].map(
    (year, index): Policy => ({
      ecosystem: "database",
      product: "sql-server",
      name: `Microsoft SQL Server ${year}`,
      source: lifecycle(
        `Microsoft SQL Server ${year} lifecycle`,
        `https://learn.microsoft.com/en-us/lifecycle/products/sql-server-${year}`,
      ),
      event: "end-of-support",
      phase: "end of Extended Support for the product",
      read(body) {
        const line = `${12 + index}.0`;
        const table = rows(body);
        const header = table.findIndex((cells) => cells[3] === "Extended End Date");
        const row = table[header + 1];
        // Microsoft serializes the local end of day as the following morning in its local-time element.
        const date =
          row?.[0] === `SQL Server ${year}` && /^(\d{1,2})\/(\d{1,2})\/(\d{4}) [67]:59:59 AM$/u.exec(row[3] ?? "");
        if (header < 0 || !date || !pageText(body).includes("Support dates are shown in the Pacific Time Zone"))
          return [];
        const [, month, day, calendarYear] = date.map(Number);
        const localDay = new Date(Date.UTC(calendarYear!, month! - 1, day!));
        if (localDay.getUTCMonth() !== month! - 1 || localDay.getUTCDate() !== day) return [];
        localDay.setUTCDate(day! - 1);
        return [{ line, date: isoDate(localDay) }];
      },
    }),
  ),
];

export const serverImageDefinitions = [
  ["tomcat", "tomcat", "4487920cec492d70ce10bf7e1a5cf8a6fd463014"],
  ["rabbitmq", "rabbitmq", "4487920cec492d70ce10bf7e1a5cf8a6fd463014"],
  ["rabbitmq", "rabbitmq", "57c55132670f2bd86384dc4481a5593cb5483f4a"],
  ["cassandra", "cassandra", "fdb271abbc24f294ba7c0261bbce9913f8308e36"],
  ["elasticsearch", "elasticsearch", "4487920cec492d70ce10bf7e1a5cf8a6fd463014"],
] as const;

export const serverImageSource = (image: string, commit: string) =>
  lifecycle(
    `Docker Official Images library/${image}`,
    `https://raw.githubusercontent.com/docker-library/official-images/${commit}/library/${image}`,
  );

export function serverSuccessor(url: string, body: string): DraftRule["replacements"] {
  const text = pageText(body);
  if (
    url === "https://httpd.apache.org/security/vulnerabilities_22.html" &&
    text.includes("Users are encouraged to migrate to 2.4.28 or later")
  ) {
    return [
      {
        purl: "pkg:generic/apache-http-server",
        vers: "vers:semver/>=2.4.28",
        name: "Apache HTTP Server 2.4.28 or later",
        kind: "upgrade",
      },
    ];
  }
  if (
    url === "https://cassandra.apache.org/_/blog/Apache-Cassandra-5.0-Announcement.html" &&
    text.includes("Users are encouraged to transition to version 4.0 or later")
  ) {
    return [
      {
        purl: "pkg:generic/cassandra",
        vers: "vers:intdot/>=4.0",
        name: "Apache Cassandra 4.0 or later",
        kind: "upgrade",
      },
    ];
  }
}

export function serverRules(
  url: string,
  body: string,
  today: string,
  read: (url: string) => string | undefined,
): DraftRule[] {
  const policy = policies.find(({ source }) => source.url === url);
  if (!policy) return [];
  const { ecosystem, product, name, purl = `pkg:generic/${product}`, phase, event, source } = policy;
  return policy.read(body).flatMap(({ line, date }) => {
    const [parsed, ...otherDates] = evidenceDates(date.replace(/(\d)(?:st|nd|rd|th)\b/giu, "$1"));
    if (!parsed || otherDates.length || parsed.precision === "year") return [];
    const deadline = parsed.precision === "day" ? parsed.iso : monthEnd(parsed.text);
    if (!deadline || !isIsoDate(deadline)) return [];
    const rule = vendorLineRule(
      ecosystem,
      purl,
      `${ecosystem}.server.${product}.${line}`,
      name,
      line,
      deadline,
      today,
      source,
      event,
    );
    const sources = [source];
    if (product === "sql-server") {
      const versions = pageText(read(sqlBuilds.url) ?? "");
      const year = name.slice(-4);
      const build = line.replace(".", "\\.");
      const section = new RegExp(`SQL Server ${year} - Build information.{0,180}\\(${build}\\.\\d+`, "u");
      if (!section.test(versions)) return [];
      sources.push(sqlBuilds);
    }
    const replacements = serverSuccessor(url, body);
    return [
      {
        ...rule,
        ...(purl.startsWith("pkg:maven/") && { vers: rule.vers.replace("vers:semver/", "vers:maven/") }),
        ...(parsed.precision === "month" && { endOfLifeMonth: parsed.iso }),
        title: `${name}${product === "sql-server" ? "" : ` ${line}`} ${phase}`,
        summary: `${source.title} publishes ${parsed.iso} for the ${phase} of ${name}${product === "sql-server" ? "" : ` ${line}`}.`,
        sources,
        ...(sources.length === 1 && {
          singleSource: {
            reason: "sole-publisher" as const,
            note: "The publisher sets the support policy for this distribution.",
          },
        }),
        ...(replacements ? { replacements } : { noSuccessor: { reason: "vendor-names-none" as const, source: url } }),
      },
    ];
  });
}

export function serverImageRules(
  image: string,
  product: string,
  commit: string,
  body: string,
  rules: readonly DraftRule[],
): DraftRule[] {
  const source = serverImageSource(image, commit);
  const tags = observedTags(body, image);
  return rules.flatMap((rule) => {
    const purl = product === "tomcat" ? "pkg:maven/org.apache.tomcat/tomcat" : `pkg:generic/${product}`;
    if (rule.purl !== purl || (product === "tomcat" && !rule.id.endsWith(".9.0"))) return [];
    const line = rule.id.split(".").slice(3).join(".");
    const matches = tags
      .filter(
        ({ tag, version }) =>
          tag.split("-")[0]!.split(".").length >= Math.max(line.split(".").length, 2) &&
          // Loose semver equates a zero-minor alias with its moving major tag.
          !/^\d+\.0(?:\.0)?(?:-|$)/u.test(tag) &&
          versContains(rule.vers, version),
      )
      .map(({ tag }) => tag);
    if (!matches.length) return [];
    const { singleSource: _, ...productRule } = rule;
    return [
      {
        ...productRule,
        id: `container.server.${image}.${line}`,
        ecosystem: "container",
        purl: `pkg:docker/library/${image}`,
        vers: normalizeVers(`vers:semver/${matches.join("|")}`),
        title: `${image} official image: ${rule.title}`,
        summary: `${rule.summary} The Docker Official Images definition ties these tags to that release line.`,
        sources: [...rule.sources, source],
        "x-container-tags": { commit, productRule: rule.id, observedTags: matches },
      },
    ];
  });
}

export const serverImporters: Importer[] = ["infrastructure", "database", "java", "container"].map((ecosystem) => {
  const images = ecosystem === "container";
  const sources = images
    ? [
        ...policies
          .filter(({ product }) => serverImageDefinitions.some(([, candidate]) => candidate === product))
          .map(({ source }) => source),
        ...serverImageDefinitions.map(([image, , commit]) => serverImageSource(image, commit)),
      ]
    : [
        ...policies.filter((policy) => policy.ecosystem === ecosystem).map(({ source }) => source),
        ...(ecosystem === "database" ? [sqlBuilds] : []),
      ];
  return {
    id: `server-software-${ecosystem}`,
    ecosystem,
    description: "Server and database support lines from maintainer policies and pinned Docker definitions",
    sources,
    async import(context) {
      const bodies = new Map(
        await Promise.all(sources.map(async ({ url }) => [url, await context.fetchText(url)] as const)),
      );
      const read = (url: string) => bodies.get(url);
      const today = isoDate(context.now);
      const products = sources.flatMap(({ url }) => serverRules(url, read(url)!, today, read));
      if (!images) {
        const notes = sources.flatMap(({ url }) =>
          url.endsWith(".pdf") && !products.some((rule) => rule.sources[0]?.url === url)
            ? ["Oracle's support table requires a text extraction of the original PDF for offline replay."]
            : [],
        );
        return { rules: products, notes };
      }
      const byId = new Map<string, DraftRule>();
      for (const [image, product, commit] of serverImageDefinitions) {
        const body = read(serverImageSource(image, commit).url)!;
        for (const rule of serverImageRules(image, product, commit, body, products)) {
          if (!byId.has(rule.id)) byId.set(rule.id, rule);
        }
      }
      return { rules: [...byId.values()], notes: [] };
    },
  };
});
