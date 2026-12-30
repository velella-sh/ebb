// Independent readers for sources shared by a handful of rules each. They dispatch on the source, not the
// importer, and answer only when the source confirms or contradicts the whole claim; everything else is left
// to the other verifiers and stays unverified.
import type { RegistryV2Rule as Rule } from "../../src/registry.js";
import { versContains } from "../../src/vers.js";
import type { Read, Verdict } from "./verify-registry.js";
import { tables } from "./verify-vendor.js";

type Answer = Verdict | undefined;
type Check = (body: string) => Answer;

const verdict = (same: boolean): Verdict => (same ? "agree" : "disagree");
const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const month = (name: string) => months.indexOf(name.slice(0, 3).toLowerCase()) + 1;
const iso = (y: number, m: number, d: number) =>
  m ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : undefined;
const DATE =
  /\d{4}[-/]\d\d[-/]\d\d|\d{1,2}\/\d{1,2}\/\d\d\b|[A-Z][a-z]{2,8} \d{1,2},? \d{4}|\d{1,2} [A-Z][a-z]{2,8} \d{4}|[A-Z][a-z]{2,8},? \d{4}/g;

/** One written date as ISO. A month without a day means its last day. */
export function day(text: string): string | undefined {
  let m;
  if ((m = text.match(/^(\d{4})[-/](\d\d)[-/](\d\d)$/))) return iso(+m[1]!, +m[2]!, +m[3]!);
  if ((m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d\d)$/))) return iso(2000 + +m[3]!, +m[1]!, +m[2]!);
  if ((m = text.match(/^([A-Za-z]+) (\d{1,2}),? (\d{4})$/))) return iso(+m[3]!, month(m[1]!), +m[2]!);
  if ((m = text.match(/^(\d{1,2}) ([A-Za-z]+) (\d{4})$/))) return iso(+m[3]!, month(m[2]!), +m[1]!);
  if ((m = text.match(/^([A-Za-z]+),? (\d{4})$/)) && month(m[1]!))
    return iso(+m[2]!, month(m[1]!), new Date(Date.UTC(+m[2]!, month(m[1]!), 0)).getUTCDate());
}
// A cell with two different dates does not say which one is meant.
function only(cell: string) {
  const found = new Set([...cell.matchAll(DATE)].map(([text]) => day(text)).filter(Boolean));
  return found.size === 1 ? [...found][0] : undefined;
}
const compare = (rule: Rule, found: string | undefined): Answer =>
  found ? verdict(found === rule.deadline) : undefined;

/** The release line of a range that covers exactly one major or minor line. */
export function line(rule: Rule) {
  const m = rule.vers.match(/^vers:[a-z]+\/>=([\d.]+)(?:-stable)?\|<([\d.]+)(?:-0|\.dev0)?$/);
  if (!m) return;
  const lower = m[1]!.split(".").map(Number),
    upper = m[2]!.split(".").map(Number);
  while (lower.length > 1 && lower.at(-1) === 0) lower.pop();
  // A lower bound such as 9.0 names the minor line 9.0 when the range stops at 9.1.
  if (lower.length === 1 && upper[0] === lower[0] && upper[1] === 1) lower.push(0);
  const next = lower.map((part, i) => (i === lower.length - 1 ? part + 1 : part));
  if (next.every((part, i) => upper[i] === part) && upper.slice(next.length).every((part) => !part))
    return lower.join(".");
}

export function column(body: string, heading: RegExp, row: (cells: string[]) => boolean): string | undefined {
  for (const table of tables(body)) {
    const head = table.findIndex((cells) => cells.some((cell) => heading.test(cell)));
    if (head < 0) continue;
    const at = table[head]!.findIndex((cell) => heading.test(cell));
    const found = table.slice(head + 1).find(row);
    if (found) return found[at];
  }
}

const lifecycle = /end-of-(?:life|support|active-support|extended-support)$/;
type Page = { url: string; purl: string; label: RegExp; heading: (event: string) => RegExp; nested?: true };

/** A layout table hides the data tables inside it from the table reader, so read the innermost ones alone. */
const innermost = (body: string) => (body.match(/<table\b(?:(?!<table\b)[\s\S])*?<\/table>/g) ?? []).join("");
const pages: Page[] = [
  {
    url: "https://www.suse.com/lifecycle/",
    purl: "sles",
    // The same page lists extensions and variants of the server in their own tables.
    label: /^SUSE Linux Enterprise Server (\d+\.\d+)$/,
    heading: () => /^General( Support)? Ends$/,
    nested: true,
  },
  {
    url: "https://adoptium.net/support/",
    purl: "eclipse-temurin",
    label: /^Java (\d+)\b/,
    heading: () => /^End of Availability/,
  },
  {
    url: "https://bell-sw.com/support/",
    purl: "bellsoft-liberica",
    label: /^JDK (\d+)$/,
    heading: () => /^LIBERICA JDK$/,
  },
  {
    url: "https://www.oracle.com/java/technologies/java-se-support-roadmap.html",
    purl: "oracle-jdk",
    // "9 - 10 (non-LTS)" is a group, not release 9.
    label: /^(\d+)\b(?! *-)/,
    heading: (event) => (event.includes("extended") ? /^Extended Support Until/ : /^Premier Support Until/),
  },
  {
    url: "https://access.redhat.com/kb/1299013",
    purl: "redhat-build-of-openjdk",
    label: /^OpenJDK (\d+)\b/,
    heading: (event) => (event.includes("extended") ? /^End of ELS-1/ : /^End of Full Support/),
  },
  {
    url: "https://www.ibm.com/support/pages/semeru-runtimes-support/",
    purl: "ibm-semeru-runtime",
    label: /^(\d+)$/,
    heading: () => /^EoA/,
  },
  {
    url: "https://www.azul.com/products/azul-support-roadmap/",
    purl: "azul-zulu",
    label: /^Java (\d+)$/,
    heading: () => /^Azul Core$/,
  },
  {
    url: "https://valkey.io/topics/releases/",
    purl: "valkey",
    label: /^([\d.]+)$/,
    heading: () => /^Security support end/,
  },
];

export function inspectTable(rule: Rule, body: string): Answer {
  const source = rule.sources[0]!.url;
  const wanted = line(rule);
  const page = pages.find((p) => p.url === source && rule.purl === "pkg:generic/" + p.purl);
  if (!page || !wanted || !rule.deadline || !lifecycle.test(rule.event)) return;
  const cell = column(
    page.nested ? innermost(body) : body,
    page.heading(rule.event),
    (cells) => cells[0]?.match(page.label)?.[1] === wanted,
  );
  return cell === undefined ? undefined : compare(rule, only(cell));
}

export function inspectFreebsd(rule: Rule, body: string): Answer {
  const release = rule.vers.match(/^vers:semver\/([\d.]+)-RELEASE\|[\d.]+$/)?.[1]?.replace(/\.0$/, "");
  if (!release || !rule.deadline || !lifecycle.test(rule.event)) return;
  const cell = column(body, /^EoL$|^Expected EoL/i, (cells) => cells.includes(release + "-RELEASE"));
  return cell === undefined ? undefined : compare(rule, only(cell));
}

export function inspectCorretto(rule: Rule, body: string): Answer {
  const wanted = line(rule);
  if (!wanted || !rule.deadline || !lifecycle.test(rule.event)) return;
  const entry = body.match(new RegExp(`Corretto ${wanted}(?: \\((?:FR|LTS)\\))?</b></p>[\\s\\S]*?</ul>`))?.[0];
  const end = entry?.match(/End of Life:(?:&nbsp;|\s)*([A-Za-z]+,? \d{4})/)?.[1];
  return end ? compare(rule, day(end)) : undefined;
}

export function inspectFunctions(rule: Rule, body: string): Answer {
  const runtime = rule.purl.match(/^pkg:generic\/google-cloud-functions-runtime\/(.+)$/)?.[1];
  if (!runtime || !rule.deadline || rule.event !== "end-of-life") return;
  const cell = column(body, /^Decommission/, (cells) => cells[2] === runtime);
  return cell === undefined ? undefined : compare(rule, only(cell));
}

export function inspectEnvoy(rule: Rule, body: string): Answer {
  const wanted = line(rule);
  if (!wanted || !rule.deadline || !lifecycle.test(rule.event)) return;
  const rows = body.split("\n").map((row) => row.split("|").map((cell) => cell.trim()));
  const at = rows.find((cells) => cells.includes("End of Life"))?.indexOf("End of Life");
  const row = rows.find((cells) => cells[1] === wanted + ".0");
  return at && row ? compare(rule, only(row[at] ?? "")) : undefined;
}

export function inspectGodot(rule: Rule, body: string): Answer {
  const wanted = line(rule);
  if (!wanted || rule.deadline || rule.event !== "end-of-life") return;
  const level = column(body, /^Support level$/, (cells) => cells[0] === "Godot " + wanted);
  if (level?.startsWith("No longer supported")) return "agree";
  if (level?.startsWith("Receives")) return "disagree";
}

export function inspectLua(rule: Rule, body: string): Answer {
  const wanted = line(rule);
  if (!wanted || rule.deadline || rule.event !== "end-of-life") return;
  const section = body.split(/<H2>/i).find((part) => part.includes(`>Lua ${wanted}</A>`));
  if (section && new RegExp(`no further releases of Lua ${wanted.replace(".", "\\.")}\\.`).test(section))
    return "agree";
}

export function inspectArchived(rule: Rule, body: string): Answer {
  const repo = rule.purl.match(/^pkg:github\/([^@]+)$/)?.[1];
  if (!repo || rule.deadline || rule.event !== "end-of-life" || rule.vers !== "vers:semver/*") return;
  // A renamed or transferred repository serves another repository's page.
  const served = body.match(/name="octolytics-dimension-repository_nwo" content="([^"]+)"/)?.[1];
  if (served?.toLowerCase() !== decodeURIComponent(repo).toLowerCase()) return;
  if (/This repository (?:was|has been) archived by/.test(body)) return "agree";
  if (body.includes('"isArchived":false')) return "disagree";
}

/** The newest stable chart version, or every listed version, carries `deprecated: true`. */
export function inspectHelm(rule: Rule, body: string): Answer {
  const chart = rule.purl.match(/^pkg:generic\/helm-chart\/[^/]+\/(.+)$/)?.[1];
  if (!chart || rule.deadline || rule.event !== "deprecated") return;
  const start = body.indexOf(`\n  ${chart}:\n`);
  if (start < 0) return;
  const releases: { version: string; deprecated: boolean }[] = [];
  for (const row of body.slice(start + chart.length + 5).split("\n")) {
    // The next chart, or the next top-level key, ends this one.
    if (/^ {0,2}[^ -]/.test(row)) break;
    if (row.startsWith("  - ")) releases.push({ version: "", deprecated: false });
    const field = row.match(/^ {2}(?:- | {2})(version|deprecated): (.*?)\s*$/);
    const release = releases.at(-1);
    if (!field || !release) continue;
    if (field[1] === "version") release.version = field[2]!.replace(/^["']|["']$/g, "");
    else release.deprecated = field[2] === "true";
  }
  if (rule.vers === "vers:semver/*") {
    const parts = (version: string) => version.split("+")[0]!.split(".").map(Number);
    const newest = releases
      .filter((r) => /^v?\d+\.\d+\.\d+(?:\+.*)?$/.test(r.version))
      .sort((a, b) => {
        const x = parts(a.version.replace(/^v/, "")),
          y = parts(b.version.replace(/^v/, ""));
        return y[0]! - x[0]! || y[1]! - x[1]! || y[2]! - x[2]!;
      })[0];
    return newest ? verdict(newest.deprecated) : undefined;
  }
  const claimed = releases.filter((r) => r.version && versContains(rule.vers, r.version));
  return claimed.length ? verdict(claimed.every((r) => r.deprecated)) : undefined;
}

export function inspectRunner(rule: Rule, body: string): Answer {
  const label = rule.purl.match(/^pkg:generic\/github-runner\/(macos|ubuntu|windows)-([\d.]+)/);
  if (!label || !rule.deadline || !/^(?:removed|scheduled-end-of-life)$/.test(rule.event)) return;
  const json = body.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  if (!json) return;
  const issue = JSON.parse(json) as { headline?: string; articleBody?: string };
  const [, os, release] = label;
  const name = os === "macos" ? "mac\\s?os" : os === "windows" ? "windows(?: server)?" : "ubuntu";
  // Ubuntu titles often shorten 22.04 to 22.
  const number = release!.replaceAll(".", "\\.").replace(/\\\.04$/, "(?:\\.04)?");
  const named = new RegExp(`${name}\\W*${number}(?![\\d.]\\d)`, "i");
  if (!named.test(issue.headline ?? "")) return;
  const text = `${issue.headline}\n${issue.articleBody}`
    .replace(/[*`]/g, "")
    .replace(/(\d)(?:st|nd|rd|th)\b/g, "$1")
    .replace(/,{2,}/g, ",");
  const phrase =
    /(?:fully unsupported (?:by|on)|Retirement:|fully retire[^.\n]*? on|(?:retired|removed) (?:on|by)|postponed until)\s*/gi;
  const found = [...text.matchAll(phrase)]
    .map((m) => text.slice(m.index + m[0].length).match(new RegExp("^(?:" + DATE.source + ")"))?.[0])
    .map((date) => date && day(date))
    .filter(Boolean);
  return found.length ? verdict(found.includes(rule.deadline)) : undefined;
}

// Release name in the title, the dates file that lists it, and the package records that list its versions.
export async function verifyDistro(rule: Rule, read: Read): Promise<Answer> {
  const [, type, raw] = rule.purl.match(/^pkg:(apk\/alpine|deb\/debian|deb\/ubuntu|rpm\/redhat)\/([^@?]+)$/) ?? [];
  const title = rule.title.match(
    / packages for (?:(Alpine) Linux (\d+\.\d+) (main|community)|(Debian|Ubuntu|Red Hat Enterprise Linux) ([\d.]+)) end of /,
  );
  if (!type || !raw || !title || !rule.deadline || !/end-of-life$/.test(rule.event)) return;
  const name = decodeURIComponent(raw);
  const distro = title[1] ?? title[4]!;
  const release = title[2] ?? title[5]!;
  const repo = title[3];
  const claimed = rule.vers
    .slice(rule.vers.indexOf("/") + 1)
    .split("|")
    .map((v) => decodeURIComponent(v));
  const dates = await read(rule.sources[0]!.url);
  // Package records move with every upload, so they are read from the capture the rule cites.
  const records = async (match: (url: string) => boolean) => {
    const source = rule.sources.slice(1).find((s) => match(s.url));
    return source?.archiveUrl ? read(source.archiveUrl) : undefined;
  };
  let end: string | undefined;
  let present: ((version: string) => boolean) | undefined;
  if (distro === "Alpine" && type === "apk/alpine") {
    type Branch = { rel_branch: string; eol_date?: string; repos?: { name: string; eol_date?: string }[] };
    const branch = (JSON.parse(dates) as { release_branches: Branch[] }).release_branches.find(
      (b) => b.rel_branch === "v" + release,
    );
    end = repo === "main" ? branch?.eol_date : branch?.repos?.find((r) => r.name === repo)?.eol_date;
    const build = await records((url) => url.includes(`/${release}-stable/${repo}/`));
    const version = build?.match(/^pkgver=(\S+)$/m)?.[1],
      revision = build?.match(/^pkgrel=(\d+)$/m)?.[1];
    if (version && revision) present = (v) => v === `${version}-r${revision}`;
  } else if (distro === "Red Hat Enterprise Linux" && type === "rpm/redhat") {
    type Version = { name: string; phases: { name: string; date?: string; end_date?: string }[] };
    const product = (JSON.parse(dates) as { data: { name: string; versions: Version[] }[] }).data.find(
      (p) => p.name === distro,
    );
    const phase = product?.versions
      .find((v) => v.name === release)
      ?.phases.find((p) => p.name === "Maintenance support");
    end = (phase?.end_date ?? phase?.date)?.slice(0, 10);
    const cves = await records((url) => url.includes("securitydata/cve.json"));
    const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (cves)
      present = (v) => v.includes(".el" + release) && new RegExp(`"${escape(name)}-\\d+:${escape(v)}"`).test(cves);
  } else if (type === "deb/" + distro.toLowerCase()) {
    const rows = dates.split("\n").map((row) => row.split(","));
    const head = rows[0]!;
    // Debian's support ends with LTS; Ubuntu's `eol` is the end of standard support.
    const column = head.indexOf(distro === "Debian" ? "eol-lts" : "eol");
    const row = rows.find((r) => r[head.indexOf("version")]?.replace(" LTS", "") === release);
    end = row?.[column];
    const series = row?.[head.indexOf("series")];
    if (distro === "Debian") {
      const body = await records((url) => url.startsWith("https://sources.debian.org/api/src/"));
      if (body) {
        const { versions } = JSON.parse(body) as { versions: { version: string; suites: string[] }[] };
        present = (v) => versions.some((entry) => entry.version === v && entry.suites.includes(series!));
      }
    } else {
      const body = await records((url) => url.endsWith("%2F" + series));
      if (body) {
        const { entries, total_size } = JSON.parse(body) as {
          entries: { display_name: string }[];
          total_size?: number;
        };
        // A paged list cannot show that a version is missing.
        if (total_size === undefined || total_size <= entries.length)
          present = (v) => entries.some((e) => e.display_name === `${name} ${v} in ${series}`);
      }
    }
  }
  if (!end || !present) return;
  return verdict(end === rule.deadline && claimed.every(present));
}

// A past date is an end, a future one a schedule; the rule's event has to say the same.
const eol = (rule: Rule) => (rule.deadline! <= rule.provenance.reviewedAt ? "end-of-life" : "scheduled-end-of-life");
const claims = (rule: Rule, event: string, found: string | undefined): Answer =>
  found ? verdict(rule.event === event && rule.deadline === found) : undefined;

/** Microsoft writes lifecycle instants in UTC; the calendar day meant is the Pacific one. */
function pacific(text: string | undefined) {
  const at = Date.parse(text + " UTC");
  if (!Number.isNaN(at)) return new Date(at - 8 * 3_600_000).toISOString().slice(0, 10);
}

export function inspectAlma(rule: Rule, body: string): Answer {
  const release = line(rule);
  if (!release || !rule.deadline) return;
  const text = body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const found = text.match(
    new RegExp(
      `Version ${release} will have active support until (\\d{1,2} \\w+ \\d{4}), and security support until (\\d{1,2} \\w+ \\d{4})`,
    ),
  );
  const active = rule.event === "end-of-active-support";
  return claims(rule, active ? rule.event : eol(rule), found ? day(found[active ? 1 : 2]!) : undefined);
}

function inspectRocky(rule: Rule, body: string): Answer {
  const release = line(rule);
  if (!release || !rule.deadline) return;
  const active = rule.event === "end-of-active-support";
  const cell = column(
    body,
    active ? /^Active Support Ends$/ : /^End of Life$/,
    (cells) => cells[0] === "Rocky Linux " + release,
  );
  return claims(rule, active ? rule.event : eol(rule), cell === undefined ? undefined : only(cell));
}

function inspectFedora(rule: Rule, body: string): Answer {
  const release = line(rule);
  if (!release || !rule.deadline) return;
  const data = JSON.parse(body) as { version?: string; eol?: string };
  return claims(rule, eol(rule), data.version === release ? (data.eol ?? undefined) : undefined);
}

function inspectWindowsServer(rule: Rule, body: string): Answer {
  const year = rule.vers.match(/^vers:intdot\/(\d{4})$/)?.[1];
  const phase = { "end-of-active-support": "Mainstream", "end-of-extended-support": "Extended" }[
    rule.event as "end-of-active-support"
  ];
  if (!year || !phase || !rule.deadline) return;
  const cell = column(body, new RegExp(`^${phase} End Date$`), (cells) => cells[0] === "Windows Server " + year);
  return claims(rule, rule.event, pacific(cell));
}

/** The lifecycle page lists versions by name; the release-health page says which build each name is. */
export function inspectWindows(rule: Rule, lifecyclePage: string, releases: string): Answer {
  const build = rule.vers.match(/^vers:intdot\/>=10\.0\.(\d+)\|<10\.0\.(\d+)$/);
  if (!build || +build[2]! !== +build[1]! + 1 || !rule.deadline) return;
  const version = releases.match(new RegExp(`Version (\\w+) \\(OS build ${build[1]}\\)`))?.[1];
  if (!version) return;
  const cell = column(lifecyclePage, /^End Date$/, (cells) => cells[0] === "Version " + version);
  return claims(rule, eol(rule), pacific(cell));
}

async function verifyOs(rule: Rule, read: Read): Promise<Answer> {
  const url = rule.sources[0]!.url;
  const name = rule.purl.replace("pkg:generic/", "");
  if (name === "almalinux" && url === "https://wiki.almalinux.org/release-notes/")
    return inspectAlma(rule, await read(url));
  if (name === "rocky-linux" && url === "https://docs.rockylinux.org/releases/")
    return inspectRocky(rule, await read(url));
  if (name === "fedora" && url === "https://bodhi.fedoraproject.org/releases/F" + line(rule))
    return inspectFedora(rule, await read(url));
  const learn = "https://learn.microsoft.com/en-us/";
  if (name === "windows-server" && url.startsWith(learn + "lifecycle/products/windows-server-"))
    return inspectWindowsServer(rule, await read(url));
  const desktop = name.match(/^windows-(1[01])-(home-pro|enterprise-education)$/);
  if (!desktop) return;
  const edition = desktop[2] === "home-pro" ? "home-and-pro" : "enterprise-and-education";
  if (url !== `${learn}lifecycle/products/windows-${desktop[1]}-${edition}`) return;
  const health =
    learn + "windows/release-health/" + (desktop[1] === "11" ? "windows11-release-information" : "release-information");
  return inspectWindows(rule, await read(url), await read(health));
}

/** An image tag rule states its Java vendor's date for the tags the official image publishes. */
async function verifyImage(rule: Rule, read: Read): Promise<Answer> {
  const name = rule.purl.match(/^pkg:docker\/library\/(amazoncorretto|azul-zulu|eclipse-temurin)$/)?.[1];
  const tags = rule.vers.replace(/^vers:semver\//, "").split("|");
  const major = Number(tags[0]!.match(/^\d+/)?.[0]);
  const manifest = rule.sources.find((s) => s.url.endsWith("/library/" + name))?.url;
  if (!name || !major || !manifest || !tags.every((tag) => tag.split("-")[0] === String(major))) return;
  const published = new Set(
    [...(await read(manifest)).matchAll(/^(?:Shared)?Tags: (.+)$/gm)].flatMap((m) => m[1]!.split(", ")),
  );
  if (!tags.every((tag) => published.has(tag))) return;
  const vendor = { ...rule, purl: "pkg:generic/" + name, vers: `vers:semver/>=${major}|<${major + 1}` };
  const body = await read(rule.sources[0]!.url);
  return name === "amazoncorretto" ? inspectCorretto(vendor, body) : inspectTable(vendor, body);
}

export function inspectAzureDatabase(rule: Rule, body: string): Answer {
  const engine = rule.purl.match(/^pkg:generic\/azure-database-(mysql|postgresql)$/)?.[1];
  const wanted = line(rule);
  if (!engine || !wanted || !rule.deadline || !lifecycle.test(rule.event)) return;
  const label = engine === "mysql" ? /^MySQL (\d+\.\d+)$/ : /^PostgreSQL (\d+)$/;
  const row = (release: string) => (cells: string[]) => cells[0]?.match(label)?.[1] === release;
  const extended = rule.event === "end-of-extended-support";
  const heading = extended ? /Extended Support End Date/ : /Standard Support End Date/;
  const end = column(body, heading, row(wanted))?.replaceAll("-", " ");
  const date = end && day(end);
  if (!date) return;
  if (date !== rule.deadline) return "disagree";
  if (!rule.replacement) return "agree";
  const next = rule.replacement.match(/flexible server (\d+(?:\.\d+)?)\.$/)?.[1];
  return next && Number(next) > Number(wanted) && column(body, heading, row(next)) ? "agree" : undefined;
}

export function inspectFunctionRuntime(rule: Rule, body: string): Answer {
  const date = inspectFunctions(rule, body);
  if (date !== "agree" || !rule.replacement) return date;
  const family = (id: string) => id.replace(/\d+$/, "");
  const own = family(rule.purl.split("/").at(-1)!);
  const later = rule.replacement.split(" or ").every((id) => {
    const end = column(body, /^Decommission/, (cells) => cells[2] === id);
    const last = end && only(end);
    return family(id) === own && !!last && last > rule.deadline!;
  });
  return later ? "agree" : undefined;
}

/** Sources whose successor claim is readable from the same table as the date. */
async function verifySuccessorTable(rule: Rule, read: Read): Promise<Answer> {
  const { url, archiveUrl } = rule.sources[0]!;
  const check = url.startsWith("https://learn.microsoft.com/en-us/azure/")
    ? inspectAzureDatabase
    : url === "https://cloud.google.com/functions/docs/runtime-support"
      ? inspectFunctionRuntime
      : undefined;
  if (!check) return;
  // Some vendors refuse automated clients; the cited capture is the fallback.
  for (const at of [url, archiveUrl?.replace(/(\/web\/\d+)\//, "$1id_/")]) {
    if (!at) continue;
    const answer = await read(at).then(
      (body) => check(rule, body),
      () => undefined,
    );
    if (answer) return answer;
  }
}

const cache = new WeakMap<Read, Map<string, Promise<string>>>();
/** Undefined leaves the rule to the next verifier. */
export async function verifyScattered(rule: Rule, read: Read): Promise<Answer> {
  const pending = cache.get(read) ?? new Map<string, Promise<string>>();
  cache.set(read, pending);
  const cached: Read = (url) => {
    const response = pending.get(url) ?? read(url);
    pending.set(url, response);
    response.catch(() => pending.delete(url));
    return response;
  };
  const stated = await verifySuccessorTable(rule, cached);
  if (stated) return stated;
  // Any other successor claim needs its own evidence, which these readers do not look for.
  if (rule.replacement) return;
  if (rule.purl.startsWith("pkg:docker/")) {
    const image = await verifyImage(rule, cached).catch(() => undefined);
    if (image) return image;
  }
  if (/^pkg:(?:apk|deb|rpm)\//.test(rule.purl)) return verifyDistro(rule, cached);
  // A vendor that cannot be read leaves the rule to the next verifier.
  const os = await verifyOs(rule, cached).catch(() => undefined);
  if (os) return os;
  const url = rule.sources[0]!.url;
  const check: Check | undefined = rule.purl.startsWith("pkg:github/godotengine/")
    ? url === "https://docs.godotengine.org/en/stable/about/release_policy.html"
      ? (body) => inspectGodot(rule, body)
      : undefined
    : rule.purl.startsWith("pkg:github/") && url.toLowerCase() === "https://github.com/" + rule.purl.slice(11)
      ? (body) => inspectArchived(rule, body)
      : rule.purl.startsWith("pkg:generic/helm-chart/") && url.endsWith("/index.yaml")
        ? (body) => inspectHelm(rule, body)
        : url.startsWith("https://github.com/actions/runner-images/issues/")
          ? (body) => inspectRunner(rule, body)
          : url === "https://raw.githubusercontent.com/envoyproxy/envoy/main/RELEASES.md"
            ? (body) => inspectEnvoy(rule, body)
            : url === "https://www.lua.org/versions.html"
              ? (body) => inspectLua(rule, body)
              : url === "https://cloud.google.com/functions/docs/runtime-support"
                ? (body) => inspectFunctions(rule, body)
                : url === "https://aws.amazon.com/corretto/faqs/"
                  ? (body) => inspectCorretto(rule, body)
                  : /^https:\/\/www\.freebsd\.org\/security\/(?:unsupported\/)?$/.test(url)
                    ? (body) => inspectFreebsd(rule, body)
                    : pages.some((p) => p.url === url)
                      ? (body) => inspectTable(rule, body)
                      : undefined;
  if (!check) return;
  try {
    const answer = check(await cached(url));
    if (answer) return answer;
  } catch {
    // Some vendors refuse automated clients; the archived page is the fallback.
  }
  // With no readable capture either, the next verifier still gets its turn.
  const capture = "https://web.archive.org/web/" + rule.provenance.reviewedAt.replaceAll("-", "") + "id_/" + url;
  return cached(capture).then(check, () => undefined);
}
