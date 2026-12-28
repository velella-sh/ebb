import { isIsoDate } from "../../src/registry.js";
import { evidenceDates } from "../sources/source-date.js";
import { pageText } from "../vendor-drift/content.js";
import { noSuccessor } from "./registry-text.js";
import type { DraftRule } from "./types.js";

type Citation = DraftRule["sources"][number];

export const devToolSources = {
  unityPolicy: {
    title: "Unity 6 release support",
    url: "https://unity.com/releases/unity-6/support",
  },
  unity2021: {
    title: "Unity 2021 LTS support extension",
    url: "https://unity.com/blog/unity-2021-long-term-support-extended",
  },
  unity6: {
    title: "Unity 6 release announcement",
    url: "https://unity.com/blog/unity-6-features-announcement",
  },
  godot: {
    title: "Godot release policy",
    url: "https://docs.godotengine.org/en/stable/about/release_policy.html",
  },
  julia: {
    title: "Julia 1.11 and Julia 1.10 LTS announcement",
    url: "https://discourse.julialang.org/t/julia-v1-11-0-has-been-released-and-v1-10-is-now-lts/121064.json",
  },
  lua: {
    title: "Lua version history",
    url: "https://www.lua.org/versions.html",
  },
  perl: {
    title: "Perl 5.44 maintenance and support policy",
    url: "https://raw.githubusercontent.com/Perl/perl5/v5.44.0/pod/perlpolicy.pod",
  },
  wordpress: {
    title: "WordPress 4.1 through 4.6 security update notice",
    url: "https://make.wordpress.org/security/2025/06/18/security-updates-will-cease-for-wordpress-versions-4-1-through-4-6/",
  },
  bazel: {
    title: "Bazel release model and support matrix",
    url: "https://bazel.build/release",
  },
  drupal: {
    title: "Drupal core release schedule",
    url: "https://www.drupal.org/about/core/policies/core-release-cycles/schedule",
  },
  magento: {
    title: "Adobe Commerce and Magento Open Source 2.3 documentation notice",
    url: "https://raw.githubusercontent.com/magento/devdocs/master/README.md",
  },
  commerce: {
    title: "Adobe Commerce lifecycle policy",
    url: "https://experienceleague.adobe.com/en/docs/commerce-operations/release/planning/lifecycle-policy",
  },
} satisfies Record<string, Citation>;

export const nixosAnnouncements = [
  ["22.11", "https://nixos.org/blog/announcements/2022/nixos-2211/"],
  ["23.05", "https://nixos.org/blog/announcements/2023/nixos-2305/"],
  ["23.11", "https://nixos.org/blog/announcements/2023/nixos-2311/"],
  ["24.05", "https://nixos.org/blog/announcements/2024/nixos-2405/"],
  ["25.05", "https://nixos.org/blog/announcements/2025/nixos-2505/"],
  ["25.11", "https://nixos.org/blog/announcements/2025/nixos-2511/"],
  ["26.05", "https://nixos.org/blog/announcements/2026/nixos-2605/"],
  ["26.11", "https://nixos.org/blog/announcements/2026/nixos-2611/"],
].map(([line, url]) => ({
  title: `NixOS ${line} release announcement`,
  url: url!,
}));

const allSources = [...Object.values(devToolSources), ...nixosAnnouncements];
export const isDevToolSource = (url: string) => allSources.some((source) => source.url === url);

const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function monthValue(value: string, year: string): string | undefined {
  const month = months.indexOf(value.slice(0, 3).toLowerCase()) + 1;
  return month ? `${year}-${String(month).padStart(2, "0")}` : undefined;
}

function nextLine(line: string): string {
  const parts = line.split(".");
  parts[parts.length - 1] = String(Number(parts.at(-1)) + 1);
  return parts.join(".");
}

function range(from: string, until = nextLine(from), scheme = "semver") {
  const version = (line: string) =>
    scheme === "semver" || scheme === "composer" ? [...line.split("."), "0", "0"].slice(0, 3).join(".") : line;
  return `vers:${scheme}/>=${version(from)}|<${version(until)}${scheme === "intdot" ? "" : "-0"}`;
}

type Product = { name: string; purl: string; ecosystem?: string };

const products = {
  unity: { name: "Unity Editor", purl: "pkg:chocolatey/unity" },
  godot: { name: "Godot", purl: "pkg:github/godotengine/godot" },
  julia: { name: "Julia", purl: "pkg:github/julialang/julia" },
  lua: { name: "Lua", purl: "pkg:generic/lua" },
  perl: { name: "Perl", purl: "pkg:generic/perl" },
  wordpress: {
    name: "WordPress core",
    purl: "pkg:github/wordpress/wordpress-develop",
    ecosystem: "php",
  },
  nixos: { name: "NixOS", purl: "pkg:generic/nixos" },
  bazel: { name: "Bazel LTS", purl: "pkg:github/bazelbuild/bazel" },
  drupal: {
    name: "Drupal core",
    purl: "pkg:composer/drupal/core",
    ecosystem: "php",
  },
  magento: {
    name: "Magento Open Source",
    purl: "pkg:github/magento/magento2",
    ecosystem: "php",
  },
  "adobe-commerce": {
    name: "Adobe Commerce",
    purl: "pkg:composer/magento/product-enterprise-edition",
    ecosystem: "php",
  },
} satisfies Record<string, Product>;

export function devToolDrafts(url: string, body: string, asOf: string, read: (url: string) => string | undefined) {
  const source = allSources.find((source) => source.url === url);
  if (!source) return [];
  const s = devToolSources;
  const drafts: DraftRule[] = [];
  const text = pageText(body);
  function add(
    key: keyof typeof products,
    line: string,
    summary: string,
    date?: string,
    vers = range(line),
    sources = [source!],
    supportOnly = false,
  ) {
    const product: Product = products[key];
    const { name, purl, ecosystem = "infrastructure" } = product;
    const endOfLifeMonth = /^\d{4}-\d{2}$/u.test(date ?? "") ? date : undefined;
    const deadline = endOfLifeMonth
      ? new Date(Date.UTC(Number(endOfLifeMonth.slice(0, 4)), Number(endOfLifeMonth.slice(5)), 0))
          .toISOString()
          .slice(0, 10)
      : date;
    if (deadline !== undefined && !isIsoDate(deadline)) return;
    const scheduled = deadline !== undefined && deadline > asOf;
    const event = scheduled ? "scheduled-end-of-life" : supportOnly ? "end-of-support" : "end-of-life";
    drafts.push({
      id: `${ecosystem}.${key}.end-of-life-${line.replaceAll("–", "-")}`,
      ecosystem,
      purl,
      vers,
      event,
      title: `${name} ${line} ${supportOnly ? "end of support" : "end of life"}`,
      summary,
      severity: scheduled ? "low" : "high",
      ...(deadline
        ? { deadline }
        : {
            noDeadline: {
              reason: "vendor-gives-no-date",
              source: url,
              checkedAt: asOf,
            },
          }),
      ...(endOfLifeMonth && { endOfLifeMonth }),
      ...(key === "bazel" && { lts: true as const }),
      ...(sources.length === 1 && {
        singleSource: {
          reason: "sole-publisher",
          note: "The publisher maintains the cited lifecycle policy or notice.",
        },
      }),
      noSuccessor: noSuccessor(url),
      sources,
    });
  }

  if (url === s.unityPolicy.url) {
    for (const [, minor, month, year] of text.matchAll(
      /Unity 6\.(\d+) LTS is supported (?:until|through) ([A-Z][a-z]+) (\d{4})/gu,
    )) {
      const date = monthValue(month!, year!);
      if (date)
        add(
          "unity",
          `6000.${minor}`,
          `Unity publishes ${month} ${year} as the end of standard LTS coverage for Unity 6.${minor}.`,
          date,
          range(`6000.${minor}`, undefined, "intdot"),
        );
    }
  } else if (url === s.unity2021.url) {
    const announcement = read(s.unity6.url);
    if (announcement && /Unity 2021 LTS\s*\. Fully supported up to the release of Unity 6/u.test(text)) {
      const content = pageText(announcement);
      const date = /([A-Z][a-z]+ \d{1,2}, \d{4}) \| [\d:]+ Min/u.exec(content)?.[1];
      const day = date && evidenceDates(date)[0]?.iso;
      if (day && /Unity 6 is now available for download/u.test(content)) {
        add(
          "unity",
          "2021.3",
          "Standard Unity 2021 LTS coverage ended with the public Unity 6 launch. Unity separately offered an additional year for enterprise customers.",
          day,
          range("2021.3", undefined, "intdot"),
          [source, s.unity6],
        );
      }
    }
  } else if (url === s.godot.url) {
    for (const row of body.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/giu)) {
      const line = /^Godot (\d+\.\d+) [A-Z][a-z]+ \d{4} No longer supported\b/u.exec(pageText(row[0]))?.[1];
      if (line)
        add(
          "godot",
          line,
          `Godot's release policy lists ${line} as no longer supported without giving a retirement date.`,
          undefined,
          `vers:semver/>=${line}.0-stable|<${nextLine(line)}.0-0`,
        );
    }
  } else if (url === s.julia.url) {
    const first = (
      JSON.parse(body) as {
        post_stream: { posts: { created_at: string; cooked: string }[] };
      }
    ).post_stream.posts[0];
    if (first && /Julia 1\.6 is now officially unmaintained/u.test(pageText(first.cooked))) {
      add(
        "julia",
        "1.6",
        "Julia's release team declared the 1.6 line unmaintained when it announced Julia 1.10 as the new LTS.",
        first.created_at.slice(0, 10),
      );
    }
  } else if (url === s.lua.url) {
    for (const [, line] of text.matchAll(/There will be no further releases of Lua (\d+\.\d+)\./gu)) {
      add(
        "lua",
        line!,
        `Lua's version archive explicitly closes the ${line} line to further releases. It gives no separate retirement date.`,
      );
    }
  } else if (url === s.perl.url) {
    const security = /^\s+5\.(\d+)\.x +\d{4}-[A-Za-z]+-\d+ +Security fixes only\s*$/mu.exec(body)?.[1];
    if (security && /\[ Any older stable release \]\s+End of life/u.test(body)) {
      for (let minor = 6; minor < Number(security); minor += 2) {
        const line = `5.${minor}`;
        add(
          "perl",
          line,
          `The Perl core policy marks stable series older than 5.${security} end-of-life without dating their retirement.`,
        );
      }
    }
  } else if (url === s.wordpress.url) {
    const match = /will cease providing updates for WordPress versions (4\.1) – (4\.6) in ([A-Z][a-z]+) (\d{4})/u.exec(
      text,
    );
    const date = match && monthValue(match[3]!, match[4]!);
    if (date)
      add(
        "wordpress",
        "4.1–4.6",
        "The WordPress Security Team ended courtesy security updates for the 4.1 through 4.6 release lines in July 2025.",
        date,
        range("4.1", "4.7"),
      );
  } else if (url === s.bazel.url) {
    for (const [, line, month, year] of text.matchAll(
      /Bazel (\d+) (?:Active|Maintenance|Deprecated) \d+\.\d+\.\d+ ([A-Z][a-z]+) (\d{4})/gu,
    )) {
      const date = monthValue(month!, year!);
      if (date)
        add(
          "bazel",
          line!,
          `The Bazel support matrix lists ${month} ${year} as the end of support for LTS major ${line}.`,
          date,
        );
    }
  } else if (url === s.drupal.url) {
    const ended = [...text.matchAll(/([A-Z][a-z]+ \d{1,2}, \d{4}) End[ -]of[ -]life for Drupal ([6-9])\./giu)].map(
      ([, date, line]) => [date!, line!] as const,
    );
    // The major version table pairs a release date with an end-of-life date.
    const table = /Drupal (10) [A-Z][a-z]+ \d{1,2}, \d{4} ([A-Z][a-z]+ \d{1,2}, \d{4})/u.exec(text);
    for (const [date, line] of [...ended, ...(table ? [[table[2]!, table[1]!] as const] : [])]) {
      const day = evidenceDates(date)[0]?.iso;
      if (day)
        add(
          "drupal",
          line,
          `The Drupal core release schedule marks major ${line} end-of-life on ${day}.`,
          day,
          range(line, nextLine(line), "composer"),
        );
    }
  } else if (url === s.magento.url) {
    if (
      /Adobe Commerce and Magento Open Source developer documentation website for the latest 2\.3 release/u.test(
        body,
      ) &&
      /the 2\.3 release line has reached end of support/u.test(body)
    ) {
      add(
        "magento",
        "2.3",
        "The maintainer's documentation notice confirms that the 2.3 release line reached end of support and supplies no date.",
        undefined,
        range("2.3"),
        [source],
        true,
      );
    }
  } else if (url === s.commerce.url) {
    for (const [, line, ended] of text.matchAll(
      /Adobe Commerce (2\.4\.\d+) [A-Z][a-z]+ \d{1,2}, \d{4} ([A-Z][a-z]+ \d{1,2}, \d{4})/gu,
    )) {
      const day = evidenceDates(ended!)[0]?.iso;
      // Only lines whose regular support is over; later columns are paid or security-only extensions.
      if (day && day <= asOf)
        add(
          "adobe-commerce",
          line!,
          `Adobe's lifecycle policy lists ${day} as the end of support for Adobe Commerce ${line}; extended and security-only periods are separate.`,
          day,
          // A -0 floor keeps patch releases such as 2.4.4-p1 inside the line.
          `vers:semver/>=${line}-0|<${nextLine(line!)}-0`,
          [source],
          true,
        );
    }
  } else {
    for (const [, line, day] of text.matchAll(
      /The old release (\d+\.\d+) “[^”]+” is now officially deprecated and will reach its end-of-life (?:and stop receiving security updates )?after (\d{4}-\d{2}-\d{2})/gu,
    )) {
      add(
        "nixos",
        line!,
        `The NixOS release announcement says channel ${line} stops receiving security updates after ${day}.`,
        day,
        range(line!, nextLine(line!), "intdot"),
      );
    }
    const current = /^NixOS (\d+\.\d+) released/u.exec(text)?.[1];
    const day = /will receive bugfixes and security updates for seven months \(up until (\d{4}-\d{2}-\d{2})\)/u.exec(
      text,
    )?.[1];
    // Releases older than 24.11 state their own end; later ones are dated by their successor's notice.
    const own = url === nixosAnnouncements.at(-1)?.url || (current !== undefined && current < "24.11");
    if (own && current && day) {
      add(
        "nixos",
        current,
        `The NixOS release announcement states that channel ${current} receives updates until ${day}.`,
        day,
        range(current, nextLine(current), "intdot"),
      );
    }
  }
  return drafts;
}
