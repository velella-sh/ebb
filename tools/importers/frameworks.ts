import { purlIdentity } from "../../src/purl.js";
import { evidenceDates } from "../sources/source-date.js";
import { pageText } from "../vendor-drift/content.js";
import { locate } from "../vendor-drift/extract.js";
import { isoDate } from "./canonical.js";
import type { DraftRule, Importer } from "./types.js";

type Source = { url: string; title: string };
type Calendar = { deadline?: string; month?: string };
type Bodies = (source: Source) => string;

type Line = {
  line: string;
  primary: string;
  evidence: Source[];
  read: (body: Bodies) => (Calendar & { members: string[] }) | undefined;
};

type Framework = {
  name: string;
  slug: string;
  ecosystem: string;
  scheme: "composer" | "gem" | "maven" | "npm";
  event: "end-of-life" | "end-of-support";
  program: string;
  lines: Line[];
};

const source = (title: string, url: string): Source => ({ title, url });
const raw = (title: string, path: string) => source(title, `https://raw.githubusercontent.com/${path}`);
const pom = (name: string, group: string, artifact: string, version: string) =>
  source(
    `${name} ${version} published BOM`,
    `https://repo.maven.apache.org/maven2/${group.replaceAll(".", "/")}/${artifact}/${version}/${artifact}-${version}.pom`,
  );

const angularJsPolicy = raw("AngularJS supported versions", "angular/angular.js/master/SECURITY.md");
const angularJsBuild = raw("AngularJS 1.8.3 distribution build", "angular/angular.js/v1.8.3/Gruntfile.js");
const angularStatus = raw(
  "Angular current support status",
  "angular/angular/main/adev/src/content/reference/releases.md",
);
const angularSchedule = source("Angular v21 historical release schedule", "https://v21.angular.dev/reference/releases");
const angularGroup = source(
  "Angular Core 20.3.0 published npm manifest",
  "https://unpkg.com/@angular/core@20.3.0/package.json",
);
const springPolicy = source(
  "Spring Framework 5.3 and 6.0 open-source support announcement",
  "https://spring.io/blog/2024/03/01/support-timeline-announcement-for-spring-framework-6-0-x-and-5-3-x/",
);
const laravelPolicy = source(
  "Laravel 8 security support table",
  "https://raw.githubusercontent.com/laravel/docs/8.x/releases.md",
);
const railsPolicy = raw(
  "Rails maintenance policy when 7.1 development started",
  "rails/rails/83d85b22074f1986077791234f737e0e4faba03b/guides/source/maintenance_policy.md",
);
const railsPriorPolicy = raw(
  "Rails maintenance policy before 7.1 development",
  "rails/rails/1b455e2e9d6937d4107e19cb32e2f98aa08886b9/guides/source/maintenance_policy.md",
);
const railsGuide = (tag: string) =>
  raw(`Rails ${tag} maintenance policy`, `rails/rails/v${tag}/guides/source/maintenance_policy.md`);
const railsAnnouncement = source(
  "Rails end-of-support announcement",
  "https://rubyonrails.org/2025/10/29/new-rails-releases-and-end-of-support-announcement",
);
const railsDropped = (
  [
    ["3.2", "4.2.0", "5.0.0"],
    ["4.0", "4.1.0", "4.2.0"],
    ["4.1", "4.2.0", "5.0.0"],
    ["4.2", "5.2.0", "6.1.0"],
    ["5.0", "5.0.0", "5.2.0"],
    ["5.1", "5.2.0", "6.1.0"],
    ["5.2", "6.1.0", "7.1.0"],
  ] as const
).map(([line, listed, dropped]) =>
  railsLine(line, [railsGuide(dropped), railsGuide(listed)], (body) => {
    const before = railsSeries(body(railsGuide(listed)));
    const after = railsSeries(body(railsGuide(dropped)));
    return before.includes(line) && after.length > 0 && !after.includes(line);
  }),
);
const railsAnnounced = [
  railsLine("6.1", [railsAnnouncement, railsGuide("7.1.0")], (body) => {
    const supported = /the following versions are currently supported:(.+?)For more information/u.exec(
      pageText(body(railsAnnouncement)),
    )?.[1];
    return (
      railsSeries(body(railsGuide("7.1.0"))).includes("6.1") &&
      !!supported?.includes("7.2.x") &&
      !supported.includes("6.1")
    );
  }),
  ...["7.0", "7.1"].map((line) =>
    railsLine(line, [railsAnnouncement], (body) =>
      pageText(body(railsAnnouncement)).includes("Rails 7.0 and 7.1 have reached their end-of-life"),
    ),
  ),
];
const railsGems = raw("Rails 6.0.0 gem specification", "rails/rails/v6.0.0/rails.gemspec");
const electronPolicy = source("Electron release schedule", "https://releases.electronjs.org/schedule");
// [line, the official release post that declares it unsupported]; earlier and later lines have no such statement here.
const reactNativeEnds = [
  ["0.68", "2023-01-12-version-071.mdx"],
  ["0.69", "2023-06-21-0.72-metro-package-exports-symlinks.mdx"],
  ["0.70", "2023-12-06-0.73-debugging-improvements-stable-symlinks.mdx"],
  ["0.71", "2024-04-22-release-0.74.mdx"],
  ["0.72", "2024-08-12-release-0.75.mdx"],
  ["0.73", "2024-10-23-release-0.76-new-architecture.mdx"],
  ["0.74", "2025-01-21-version-0.77.mdx"],
  ["0.75", "2025-02-19-react-native-0.78.mdx"],
  ["0.76", "2025-04-08-react-native-0.79.mdx"],
  ["0.85", "2026-10-19-react-native-0.88.mdx"],
  ["0.86", "2026-12-09-react-native-0.89.mdx"],
] as const;
const quarkusPolicy = source("Quarkus community end-of-life releases", "https://quarkus.io/eol/");

function tableDay(html: string, lineHeader: string, dateHeader: string, line: string) {
  const [match] = locate(html, {
    kind: "html-table",
    lineHeader,
    dateHeader,
    targets: [{ ruleId: line, line }],
  });
  const date = match && "dates" in match && match.dates?.length === 1 ? match.dates[0] : undefined;
  return date?.precision === "day" ? date.iso : undefined;
}

function composerMembers(input: string, primary: string, namespace: string) {
  const manifest = JSON.parse(input) as { name?: string; replace?: Record<string, string> };
  if (manifest.name !== primary) return [];
  return Object.entries(manifest.replace ?? {})
    .filter(([name, version]) => name.startsWith(namespace) && version === "self.version")
    .map(([name]) => name);
}

function mavenMembers(input: string, group: string, version: string) {
  return [
    ...input.matchAll(
      /<dependency>\s*<groupId>([^<]+)<\/groupId>\s*<artifactId>([^<]+)<\/artifactId>\s*<version>([^<]+)<\/version>/gu,
    ),
  ]
    .filter((match) => match[1] === group && match[3] === version)
    .map((match) => `${group}/${match[2]}`);
}

function severeRailsSeries(input: string) {
  const section = /\nSevere Security Issues\n-+\n([\s\S]+?)\nUnsupported Release Series\n/u.exec(input)?.[1];
  return section?.match(/\*\*Currently included series:\*\* ([^\n]+)/u)?.[1]?.match(/\d+\.\d+\.Z/gu);
}

function railsSeries(input: string) {
  const listed = [...input.matchAll(/\*\*Currently included series:\*\* ([^\n]+)/gu)].at(-1)?.[1];
  return [...(listed ?? "").matchAll(/(\d+\.\d+)\.z/giu)].map((match) => match[1]!);
}

function railsLine(line: string, evidence: Source[], ended: (body: Bodies) => boolean): Line {
  return { line, primary: "rails", evidence, read: (body) => (ended(body) ? { members: ["rails"] } : undefined) };
}

/** The security date is the last cell of a release table row. */
function laravelDeadline(policy: string, line: string) {
  if (!policy.includes("| Security Fixes Until |")) return;
  const row = policy.split("\n").find((text) => text.startsWith(`| ${line} |`) || text.startsWith(`| ${line} (LTS) |`));
  const [date] = evidenceDates(row?.split("|").at(-2) ?? "");
  return date?.precision === "day" ? date.iso : undefined;
}

function laravelLine(line: string, docs: string): Line {
  const policy = raw(`Laravel ${docs} release support table`, `laravel/docs/${docs}/releases.md`);
  return {
    line,
    primary: "laravel/framework",
    evidence: [policy],
    read(body) {
      const deadline = laravelDeadline(body(policy), line);
      if (deadline) return { deadline, members: ["laravel/framework"] };
    },
  };
}

function symfonyLine(line: string, manifest?: Source): Line {
  const policy = source(`Symfony ${line} release status JSON`, `https://symfony.com/releases/${line}.json`);
  return {
    line,
    primary: "symfony/symfony",
    evidence: manifest ? [policy, manifest] : [policy],
    read(body) {
      const release = JSON.parse(body(policy)) as { version?: string; is_eoled?: boolean; eol?: string };
      if (release.version !== line || release.is_eoled !== true || !release.eol) return;
      const date = /^(0[1-9]|1[0-2])\/(\d{4})$/u.exec(release.eol);
      const members = manifest ? composerMembers(body(manifest), "symfony/symfony", "symfony/") : ([] as string[]);
      if (!date || (manifest && !members.length)) return;
      const month = `${date[2]}-${date[1]}`;
      const deadline = new Date(Date.UTC(Number(date[2]), Number(date[1]), 0)).toISOString().slice(0, 10);
      return { deadline, month, members: ["symfony/symfony", ...members] };
    },
  };
}

const phpunitPolicy = source("PHPUnit supported versions", "https://phpunit.de/supported-versions.html");

const laravelManifest = raw("Laravel 8.83.0 Composer manifest", "laravel/framework/v8.83.0/composer.json");
const symfonyManifest = raw("Symfony 7.2.9 Composer manifest", "symfony/symfony/v7.2.9/composer.json");
const quarkusBom = pom("Quarkus", "io.quarkus", "quarkus-bom", "3.8.6.1");
const frameworks: Framework[] = [
  {
    name: "AngularJS",
    slug: "angularjs",
    ecosystem: "npm",
    scheme: "npm",
    event: "end-of-support",
    program: "upstream support",
    lines: [
      {
        line: "1.8",
        primary: "angular",
        evidence: [angularJsPolicy, angularJsBuild],
        read(body) {
          const policy = body(angularJsPolicy);
          if (
            !policy.includes("AngularJS support has officially ended as of January 2022.") ||
            !/^\| 1\.8\.x\s+\| :x:\s+\| All support ended\s+\|/mu.test(policy)
          )
            return;
          // These are the separately published npm distributions built by this release.
          const packages = [
            "angular",
            "angular-animate",
            "angular-aria",
            "angular-cookies",
            "angular-loader",
            "angular-message-format",
            "angular-messages",
            "angular-mocks",
            "angular-resource",
            "angular-route",
            "angular-sanitize",
            "angular-touch",
          ];
          const build = body(angularJsBuild);
          return { members: packages.filter((name) => build.includes(`'build/${name}.js'`)) };
        },
      },
    ],
  },
  {
    name: "Angular",
    slug: "angular",
    ecosystem: "npm",
    scheme: "npm",
    event: "end-of-support",
    program: "upstream LTS",
    lines: [
      {
        line: "20",
        primary: "@angular/core",
        evidence: [angularSchedule, angularStatus, angularGroup],
        read(body) {
          if (!/Angular versions v\d+ to v20 are no longer supported\./u.test(body(angularStatus))) return;
          const deadline = tableDay(body(angularSchedule), "Version", "LTS ends", "^20.0.0");
          const manifest = JSON.parse(body(angularGroup)) as {
            name?: string;
            version?: string;
            "ng-update"?: { packageGroup?: string[] };
          };
          if (
            !deadline ||
            manifest.name !== "@angular/core" ||
            manifest.version !== "20.3.0" ||
            !Array.isArray(manifest["ng-update"]?.packageGroup)
          )
            return;
          // The metadata still names Bazel, which has no release on the Angular 20 line.
          return {
            deadline,
            members: manifest["ng-update"].packageGroup.filter(
              (name) => name.startsWith("@angular/") && name !== "@angular/bazel",
            ),
          };
        },
      },
    ],
  },
  {
    name: "Spring Framework",
    slug: "spring-framework",
    ecosystem: "java",
    scheme: "maven",
    event: "end-of-support",
    program: "open-source support",
    lines: ["5.3.39", "6.0.23"].map((version) => {
      const bom = pom("Spring Framework", "org.springframework", "spring-framework-bom", version);
      return {
        line: version.split(".").slice(0, 2).join("."),
        primary: "org.springframework/spring-core",
        evidence: [springPolicy, bom],
        read(body) {
          const announcement = pageText(body(springPolicy)).match(
            /last 6\.0\.x and 5\.3\.x releases will be published in August, with the official end of open source support on ([A-Z][a-z]+ \d{1,2}, \d{4})\./u,
          );
          const deadline = announcement ? evidenceDates(announcement[1]!)[0]?.iso : undefined;
          if (deadline) return { deadline, members: mavenMembers(body(bom), "org.springframework", version) };
        },
      };
    }),
  },
  {
    name: "Laravel",
    slug: "laravel",
    ecosystem: "php",
    scheme: "composer",
    event: "end-of-support",
    program: "upstream security support",
    lines: [
      {
        line: "8",
        primary: "laravel/framework",
        evidence: [laravelPolicy, laravelManifest],
        read(body) {
          const policy = body(laravelPolicy);
          const row = /^\| 8 \|[^|]*\|[^|]*\|[^|]*\| ([^|]+?) \|$/mu.exec(policy);
          if (!policy.includes("| Version | PHP (*) | Release | Bug Fixes Until | Security Fixes Until |") || !row)
            return;
          const [date] = evidenceDates(row[1]!);
          const deadline = date?.precision === "day" ? date.iso : undefined;
          const members = composerMembers(body(laravelManifest), "laravel/framework", "illuminate/");
          if (deadline && members.length) return { deadline, members: ["laravel/framework", ...members] };
        },
      },
      ...["5.0", "5.1", "5.2", "5.3", "5.4", "5.5", "5.6", "5.7", "5.8"].map((line) => laravelLine(line, "5.8")),
      ...["6", "7", "9"].map((line) => laravelLine(line, "9.x")),
    ],
  },
  {
    name: "Rails",
    slug: "rails",
    ecosystem: "ruby",
    scheme: "gem",
    event: "end-of-support",
    program: "upstream security support",
    lines: [
      {
        line: "6.0",
        primary: "rails",
        evidence: [railsPolicy, railsPriorPolicy, railsGems],
        read(body) {
          const previous = severeRailsSeries(body(railsPriorPolicy));
          const current = severeRailsSeries(body(railsPolicy));
          if (
            !previous?.includes("6.0.Z") ||
            !current?.includes("6.1.Z") ||
            current.includes("6.0.Z") ||
            !body(railsPolicy).includes("no new versions released")
          )
            return;
          const manifest = body(railsGems);
          if (
            !manifest.includes('s.name        = "rails"') ||
            !/s\.version\s*= version/u.test(manifest) ||
            !manifest.includes('File.expand_path("RAILS_VERSION", __dir__)')
          )
            return;
          const members = [...manifest.matchAll(/s\.add_dependency "([a-z]+)",\s+version\s*$/gmu)].map(
            (match) => match[1]!,
          );
          if (members.length) return { members: ["rails", ...members] };
        },
      },
      ...railsDropped,
      ...railsAnnounced,
    ],
  },
  {
    name: "Symfony",
    slug: "symfony",
    ecosystem: "php",
    scheme: "composer",
    event: "end-of-support",
    program: "upstream security support",
    lines: [
      symfonyLine("7.2", symfonyManifest),
      ...[
        "2.0 2.1 2.2 2.3 2.4 2.5 2.6 2.7 2.8 3.0 3.1 3.2 3.3 3.4",
        "4.0 4.1 4.2 4.3 4.4 5.0 5.1 5.2 5.3 6.0 6.1 6.2 6.3 7.0 7.1 7.3 8.0",
      ]
        .flatMap((lines) => lines.split(" "))
        .map((line) => symfonyLine(line)),
    ],
  },
  {
    name: "PHPUnit",
    slug: "phpunit",
    ecosystem: "php",
    scheme: "composer",
    event: "end-of-life",
    program: "upstream support",
    lines: ["1", "2", "3", "4", "5", "6", "7"].map((line) => ({
      line,
      primary: "phpunit/phpunit",
      evidence: [phpunitPolicy],
      read(body) {
        const deadline = tableDay(body(phpunitPolicy), "Major Version", "End of Life", `PHPUnit ${line}`);
        if (deadline) return { deadline, members: ["phpunit/phpunit"] };
      },
    })),
  },
  {
    name: "Electron",
    slug: "electron",
    ecosystem: "npm",
    scheme: "npm",
    event: "end-of-life",
    program: "upstream support",
    lines: Array.from({ length: 41 }, (_, index) => String(index + 2)).map((line) => ({
      line,
      primary: "electron",
      evidence: [electronPolicy],
      read(body) {
        const deadline = tableDay(body(electronPolicy), "Release", "End of Life", `${line}.0.0`);
        if (deadline) return { deadline, members: ["electron"] };
      },
    })),
  },
  {
    name: "React Native",
    slug: "react-native",
    ecosystem: "npm",
    scheme: "npm",
    event: "end-of-support",
    program: "release support",
    lines: reactNativeEnds.map(([line, file]) => {
      const post = raw(
        `React Native ${line} end of support announcement`,
        `facebook/react-native-website/5c0e3fe15324bf8ce1e84dc28e682a44f1ff0f67/website/blog/${file}`,
      );
      const unsupported = new RegExp(`(?<![\\d.])${line.replace(".", "\\.")}\\.x[^.]{0,30}\\bunsupported\\b`, "u");
      return {
        line,
        primary: "react-native",
        evidence: [post],
        read(body) {
          const text = body(post);
          if (!unsupported.test(text)) return;
          // The site publishes a post under its front matter date, or under the file name date without one.
          const deadline = /^date: (\d{4}-\d{2}-\d{2})/mu.exec(text)?.[1] ?? file.slice(0, 10);
          return { deadline, members: ["react-native"] };
        },
      };
    }),
  },
  {
    name: "Quarkus",
    slug: "quarkus",
    ecosystem: "java",
    scheme: "maven",
    event: "end-of-support",
    program: "community maintenance",
    lines: [
      {
        line: "3.8",
        primary: "io.quarkus/quarkus-core",
        evidence: [quarkusPolicy, quarkusBom],
        read(body) {
          const deadline = tableDay(body(quarkusPolicy), "Release", "End of Life", "3.8 LTS");
          const core = new Set(["io.quarkus/quarkus-core", "io.quarkus/quarkus-arc", "io.quarkus/quarkus-vertx"]);
          if (deadline)
            return {
              deadline,
              members: mavenMembers(body(quarkusBom), "io.quarkus", "3.8.6.1").filter((name) => core.has(name)),
            };
        },
      },
    ],
  },
];

function frameworkSources(framework: Framework) {
  return [...new Map(framework.lines.flatMap(({ evidence }) => evidence).map((entry) => [entry.url, entry])).values()];
}

export function frameworkRules(framework: Framework, body: Bodies, day: string, selectedLine?: string) {
  const rules: DraftRule[] = [];
  const notes: string[] = [];
  const purl = (name: string) => purlIdentity(`pkg:${framework.scheme}/${name}`);
  for (const { line, primary, evidence, read } of framework.lines) {
    if (selectedLine && line !== selectedLine) continue;
    const claim = read(body);
    if (!claim?.members.includes(primary)) {
      notes.push(`${framework.name} ${line}: support or package membership could not be established.`);
      continue;
    }
    const parts = line.split(".").map(Number);
    const next = parts.map((part, index) => part + Number(index === parts.length - 1));
    const bound = (values: number[]) => [...values, 0, 0].slice(0, 3).join(".");
    const lower = framework.slug === "angular" ? `${bound(parts)}-0` : bound(parts);
    const upperSuffix = { npm: "-0", composer: "-0", maven: "-alpha", gem: ".a" }[framework.scheme];
    const upper = `${bound(next)}${upperSuffix}`;
    const scheduled = !!claim.deadline && day <= claim.deadline;
    const event = scheduled ? "scheduled-end-of-life" : framework.event;
    for (const member of new Set(claim.members)) {
      const id = `${framework.ecosystem}.framework.${framework.slug}.${member.replace(/^@/u, "").replaceAll("/", ".")}.${line}.support`;
      rules.push({
        id:
          framework.slug === "angular" && member === primary
            ? "npm.package.angular.core.v20.scheduled-end-of-life"
            : id,
        ecosystem: framework.ecosystem,
        purl: purl(member),
        vers: `vers:${framework.scheme}/>=${lower}|<${upper}`,
        event,
        title: `${member} ${line} ${framework.program} ${scheduled ? "ends" : "ended"}`,
        summary: `${framework.name} ${line} ${framework.program} ${scheduled ? "ends" : "has ended"} for this package.`,
        severity: scheduled ? "low" : "high",
        ...(claim.deadline && { deadline: claim.deadline }),
        ...(claim.month && { endOfLifeMonth: claim.month }),
        ...(!claim.deadline && {
          noDeadline: { reason: "vendor-gives-no-date" as const, source: evidence[0]!.url, checkedAt: day },
        }),
        // A release calendar can list other lines without designating a package-level successor.
        noSuccessor: { reason: "vendor-names-none", source: evidence[0]!.url },
        ...(evidence.length === 1 && {
          singleSource: {
            reason: "sole-publisher" as const,
            note: `The ${framework.name} project publishes the end-of-life dates for these ${framework.scheme} release lines.`,
          },
        }),
        sources: evidence.map((item) => ({ ...item, accessedAt: day })),
        "x-framework-family": { id: framework.slug, line, primary: purl(primary) },
      });
    }
  }
  return { rules, notes };
}

export const frameworkImporters: Importer[] = frameworks.map((framework) => ({
  id: `framework-${framework.slug}`,
  ecosystem: framework.ecosystem,
  description: `Lifecycle and co-versioned packages for ${framework.name}`,
  sources: frameworkSources(framework),
  async import(context) {
    const bodies = new Map(
      await Promise.all(this.sources.map(async ({ url }) => [url, await context.fetchText(url)] as const)),
    );
    return frameworkRules(framework, ({ url }) => bodies.get(url)!, isoDate(context.now));
  },
}));

export function frameworkForImporter(id: string) {
  return frameworks.find(({ slug }) => id === `framework-${slug}`);
}
