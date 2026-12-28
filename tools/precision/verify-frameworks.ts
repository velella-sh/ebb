import type { RegistryV2Rule as Rule } from "../../src/registry.js";
import type { Read, Verdict } from "./verify-registry.js";
import { tables } from "./verify-vendor.js";

const GITHUB = "https://raw.githubusercontent.com/";

// Hundreds of rules share a page, so fetch each one once per reader.
const pages = new WeakMap<Read, Map<string, Promise<string>>>();
export function once(read: Read, url: string) {
  const known = pages.get(read) ?? new Map<string, Promise<string>>();
  pages.set(read, known);
  let page = known.get(url);
  if (!page) {
    page = read(url);
    known.set(url, page);
    page.catch(() => known.delete(url));
  }
  return page;
}

const verdict = (agrees: boolean): Verdict => (agrees ? "agree" : "disagree");
const day = (text: string) => new Date(text.replace(/(\d)(?:st|nd|rd|th)\b/, "$1") + " UTC").toISOString().slice(0, 10);
const prose = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ");

// Parsing the large removed-gates page per rule would stall every other request.
const rows = new Map<string, string[][]>();
function tableRows(page: string) {
  let parsed = rows.get(page);
  if (!parsed) rows.set(page, (parsed = tables(page).flat()));
  return parsed;
}

async function npmMember(read: Read, name: string, version: string, repository: string) {
  const manifest = JSON.parse(await once(read, `https://registry.npmjs.org/${name}/${version}`)) as {
    repository?: { url?: string };
  };
  return manifest.repository?.url?.replace(/\.git$/, "").endsWith("github.com/" + repository) ?? false;
}

type Manifest = { name: string; replace?: Record<string, string> };
async function composerMember(read: Read, name: string, url: string) {
  const manifest = JSON.parse(await once(read, url)) as Manifest;
  return manifest.name === name || manifest.replace?.[name] === "self.version";
}

async function kubernetesGate(rule: Rule, read: Read, name: string): Promise<Verdict> {
  const minor = rule.vers.match(/^vers:semver\/>=1\.(\d+)\.0$/)?.[1];
  const gate = name.split("/").at(-1)!;
  if (!minor) return "disagree";
  const release = new RegExp(`^https://kubernetes\\.io/blog/[\\d/]+/kubernetes-v1-${minor}-release/$`);
  const announcement = rule.sources.find((source) => release.test(source.url))?.url;
  if (!announcement) return "unverified";
  const url = "https://kubernetes.io/docs/reference/command-line-tools-reference/feature-gates-removed/";
  const last = tableRows(await once(read, url))
    // Columns: feature, default, stage, first release, last release.
    .filter((row) => row[0] === gate)
    .map((row) => Number(row[4]?.match(/^1\.(\d+)$/)?.[1]));
  if (!last.length || last.some(Number.isNaN)) return "unverified";
  const post = await once(read, announcement);
  const published = post.match(/article:published_time["']? content=["']?(\d{4}-\d\d-\d\d)/)?.[1];
  if (!published || !new RegExp(`<title>Kubernetes (v)?1\\.${minor}\\b`).test(post)) return "unverified";
  return verdict(Math.max(...last) + 1 === Number(minor) && rule.deadline === published);
}

/** Each family is read from the vendor's own pages, never through the importer. */
export async function verifyFramework(rule: Rule, read: Read): Promise<Verdict | undefined> {
  const owner = rule.provenance.importer ?? "";
  const name = decodeURIComponent(rule.purl.replace(/^pkg:[^/]+\//, ""));
  if (owner === "kubernetes-gates")
    return rule.event === "removed" && !rule.replacement ? kubernetesGate(rule, read, name) : "disagree";
  if (!owner.startsWith("framework-")) return undefined;
  const [, major, minor] = (rule.vers.match(/>=(\d+)\.(\d+)\.0/) ?? []).map(Number);
  if (major === undefined || minor === undefined) return "unverified";
  const line = `${major}.${minor}`;
  const next = `${major}.${minor + 1}.0`;
  // The claim has one shape: this line, no longer supported, with exactly the vendor's date if it has one.
  const claim = (range: string, deadline: string | undefined, member: boolean) =>
    verdict(
      rule.event === "end-of-support" &&
        !rule.replacement &&
        rule.vers === range &&
        rule.deadline === deadline &&
        member,
    );
  switch (owner) {
    case "framework-angular": {
      // The next major's documentation is frozen and still lists this line's dates.
      const rows = tables(await once(read, `https://v${major + 1}.angular.dev/reference/releases`)).find((table) =>
        table[0]?.includes("LTS ends"),
      );
      const end = rows?.find((row) => row[0]?.replace("^", "") === `${major}.0.0`)?.[rows[0]!.indexOf("LTS ends")];
      if (!end || !/^\d{4}-\d\d-\d\d$/.test(end)) return "unverified";
      const member = await npmMember(read, name, `${major}.0.0`, "angular/angular");
      return claim(`vers:npm/>=${major}.0.0-0|<${major + 1}.0.0-0`, end, member);
    }
    case "framework-angularjs": {
      const policy = await once(read, GITHUB + "angular/angular.js/master/SECURITY.md");
      const row = policy.split("\n").find((text) => text.split("|")[1]?.trim() === line + ".x");
      if (!row || !policy.includes("AngularJS support has officially ended")) return "unverified";
      if (!row.includes("All support ended")) return "disagree";
      const member = await npmMember(read, name, `${line}.0`, "angular/angular.js");
      return claim(`vers:npm/>=${line}.0|<${next}-0`, undefined, member);
    }
    case "framework-laravel": {
      // Before 6.0 each minor was its own release line, all listed by the last 5.x notes.
      const old = major === 5;
      const notes = await once(read, `${GITHUB}laravel/docs/${old ? "5.8" : major + ".x"}/releases.md`);
      const cells = notes.split("\n").map((text) => text.split("|").map((cell) => cell.trim()));
      const column = cells.find((row) => row.includes("Security Fixes Until"))?.indexOf("Security Fixes Until");
      const release = old ? line : String(major);
      const end = column && cells.find((row) => (old ? row[1]?.replace(" (LTS)", "") : row[1]) === release)?.[column];
      if (!end) return "unverified";
      const branch = old ? line : `${major}.x`;
      const member = await composerMember(read, name, `${GITHUB}laravel/framework/${branch}/composer.json`);
      const range = old ? `>=${line}.0|<${next}-0` : `>=${major}.0.0|<${major + 1}.0.0-0`;
      return claim(`vers:composer/${range}`, day(end), member);
    }
    case "framework-symfony": {
      const status = JSON.parse(await once(read, `https://symfony.com/releases/${line}.json`)) as { eol?: string };
      const [month, year] = (status.eol?.match(/^(\d\d)\/(\d{4})$/)?.slice(1) ?? []).map(Number);
      if (!month || !year) return "unverified";
      // Symfony publishes a month; the rule's date is its last day.
      const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
      const member = await composerMember(read, name, `${GITHUB}symfony/symfony/${line}/composer.json`);
      return claim(`vers:composer/>=${line}.0|<${next}-0`, end, member);
    }
    case "framework-spring-framework": {
      const url = rule.sources[0]!.url;
      if (!url.startsWith("https://spring.io/blog/")) return "unverified";
      const announced = prose(await once(read, url)).match(
        /last ([\d.x and,]+) releases will be published in \w+, with the official end of open source support on (\w+ \d{1,2}, \d{4})/,
      );
      if (!announced?.[1]!.split(/[ ,]+/).includes(line + ".x")) return "unverified";
      const repository = "https://repo.maven.apache.org/maven2/org/springframework/spring-framework-bom/";
      const metadata = await once(read, repository + "maven-metadata.xml");
      const latest = [...metadata.matchAll(/<version>([^<]+)<\/version>/g)]
        .map((found) => found[1]!)
        .filter((version) => version.startsWith(line + "."))
        .at(-1);
      if (!latest) return "unverified";
      const bom = await once(read, `${repository}${latest}/spring-framework-bom-${latest}.pom`);
      const [group, artifact] = name.split("/");
      const member = group === "org.springframework" && bom.includes(`<artifactId>${artifact}</artifactId>`);
      return claim(`vers:maven/>=${line}.0|<${next}-alpha`, day(announced[2]!), member);
    }
    case "framework-rails": {
      // Rails names supported series per commit, so only pinned copies of its own policy count.
      const pinned =
        /^https:\/\/raw\.githubusercontent\.com\/rails\/rails\/[0-9a-f]{40}\/guides\/source\/maintenance_policy\.md$/;
      const [current, earlier] = rule.sources.filter((source) => pinned.test(source.url));
      if (!current || !earlier) return "unverified";
      const series = (policy: string) =>
        policy
          .split(/^(?=[^\n]+\n-{3,}$)/m)
          .filter((section) => /^(Severe )?Security Issues\n/.test(section))
          .flatMap((section) => section.match(/\*\*Currently included series:\*\*[^\n]+/g) ?? [])
          .flatMap((list) => [...list.matchAll(/(\d+)\.(\d+)\.Z/g)].map((found) => [+found[1]!, +found[2]!] as const));
      const now = series(await once(read, current.url));
      const before = series(await once(read, earlier.url));
      if (!now.length || !before.some(([a, b]) => a === major && b === minor)) return "unverified";
      if (now.some(([a, b]) => a < major || (a === major && b <= minor))) return "disagree";
      const gemspec = await once(read, `${GITHUB}rails/rails/v${line}.0/rails.gemspec`);
      const member = name === "rails" || new RegExp(`add_dependency\\s+"${name}",\\s+version\\b`).test(gemspec);
      return claim(`vers:gem/>=${line}.0|<${next}.a`, undefined, member);
    }
  }
  return undefined;
}
