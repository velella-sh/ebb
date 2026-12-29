// Independent readers for vendor pages that list one release line per row. They answer only when the page
// states the whole claim, including a successor; everything else stays unverified.
import type { RegistryV2Rule as Rule } from "../../src/registry.js";
import { versContains } from "../../src/vers.js";
import { once } from "./verify-frameworks.js";
import type { Read, Verdict } from "./verify-registry.js";
import { column, day, inspectRunner, line } from "./verify-scattered.js";
import { tables } from "./verify-vendor.js";

type Answer = Verdict | undefined;

const verdict = (same: boolean): Verdict => (same ? "agree" : "disagree");
/** A date written inside other words, such as "EOL Nov 2025". */
const stated = (cell = "") => day(cell.replace(/^EOL\s+/, "").replace(/\s*\[\d+\]$/, ""));
const past = (rule: Rule, date = rule.deadline) => !!date && date <= rule.provenance.reviewedAt;

function inspectElectron(rule: Rule, body: string): Answer {
  const major = line(rule);
  if (!major || rule.event !== "end-of-life" || !past(rule) || rule.replacement) return;
  // A dagger marks an estimate, which `day` refuses.
  const end = stated(column(body, /^End of Life$/, (cells) => cells[0] === major + ".0.0"));
  return end ? verdict(end === rule.deadline) : undefined;
}

function inspectWagtail(rule: Rule, body: string): Answer {
  const wanted = line(rule);
  if (!wanted || rule.event !== "end-of-support" || !past(rule)) return;
  const end = (label: RegExp) =>
    stated(column(body, /^Security support/, (cells) => label.test(cells[0] ?? "") && !!cells[3]));
  const date = end(new RegExp(`^${wanted.replace(".", "\\.")}(?: LTS)?\\*?$`));
  if (!date) return;
  if (date !== rule.deadline) return "disagree";
  if (!rule.replacement) return "agree";
  const next = rule.replacement.match(/^Wagtail ([\d.]+) LTS or a newer supported release$/)?.[1];
  const later = next && end(new RegExp(`^${next.replace(".", "\\.")} LTS$`));
  return later && later > rule.deadline! ? "agree" : undefined;
}

function inspectAnsible(rule: Rule, body: string): Answer {
  const wanted = line(rule);
  if (!wanted || rule.event !== "end-of-life") return;
  const rows = tables(body);
  if (rule.purl === "pkg:pypi/ansible-core") {
    const table = rows.find((t) => t[0]?.[2] === "End Of Life");
    const end = stated(table?.find((cells) => cells[0] === wanted)?.[2]);
    if (!end || !past(rule)) return;
    if (end !== rule.deadline) return "disagree";
    const maintained = table!.some((cells) => (stated(cells[2]) ?? "") > rule.provenance.reviewedAt);
    return !rule.replacement || (rule.replacement === "A maintained ansible-core release" && maintained)
      ? "agree"
      : undefined;
  }
  if (rule.purl !== "pkg:pypi/ansible" || rule.deadline) return;
  const table = rows.find((t) => t[0]?.[0] === "Ansible Community Package Release");
  const status = table?.find((cells) => cells[0]?.startsWith(wanted + ".x "))?.[1];
  if (status?.startsWith("Current")) return "disagree";
  if (!status?.startsWith("Unmaintained")) return;
  const maintained = table!.some((cells) => cells[1]?.startsWith("Current"));
  return !rule.replacement || (rule.replacement === "A maintained Ansible community package release" && maintained)
    ? "agree"
    : undefined;
}

function inspectPerl(rule: Rule, body: string): Answer {
  const minor = Number(line(rule)?.match(/^5\.(\d+)$/)?.[1]);
  if (!minor || minor % 2 || rule.event !== "end-of-life" || rule.deadline || rule.replacement) return;
  const supported = [...body.matchAll(/^\s+5\.(\d+)\.x\s+\d{4}-\w{3}-\d\d\s+\S/gm)].map((m) => Number(m[1]));
  if (!supported.length || !/\[ Any older stable release \]\s+End of life/.test(body)) return;
  if (supported.includes(minor)) return "disagree";
  if (minor < Math.min(...supported)) return "agree";
}

function inspectKubernetes(rule: Rule, body: string): Answer {
  const wanted = line(rule);
  if (!wanted) return;
  const prose = body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  // Supported releases are listed as blocks, finished ones in a table.
  const end = (release: string) =>
    prose.match(
      new RegExp(
        ` ${release.replace(".", "\\.")} Latest Release: \\S+ \\(released: [\\d-]+ ?\\) End of Life: (\\d{4}-\\d\\d-\\d\\d)`,
      ),
    )?.[1] ?? stated(column(body, /^End Of Life Date$/, (cells) => cells[0] === release));
  const date = end(wanted);
  if (!date) return;
  if (rule.event !== (past(rule) ? "end-of-life" : "scheduled-end-of-life") || date !== rule.deadline)
    return "disagree";
  if (!rule.replacement) return "agree";
  const next = rule.replacement.match(/^Kubernetes ([\d.]+) or later$/)?.[1];
  const later = next && end(next);
  return later && later > date ? "agree" : undefined;
}

// A past date is an end, a future one a schedule; the rule's event has to say the same.
const tense = (rule: Rule, ended: RegExp) =>
  past(rule) ? ended.test(rule.event) : rule.event === "scheduled-end-of-life";

function inspectUbuntu(rule: Rule, body: string): Answer {
  const release = line(rule)?.match(/^(\d\d)\.(\d+)$/);
  if (!release || !rule.deadline || rule.replacement || !/end-of-life$/.test(rule.event)) return;
  const [head, ...rows] = body.split("\n").map((row) => row.split(","));
  const version = `${release[1]}.${release[2]!.padStart(2, "0")}`;
  const row = rows.find((cells) => cells[0]?.replace(" LTS", "") === version);
  const end = row?.[head!.indexOf("eol")];
  return end ? verdict(tense(rule, /^end-of-life$/) && end === rule.deadline) : undefined;
}

/** Each release row lists its release day, the end of community support and the end of extended support. */
async function inspectRabbitmq(rule: Rule, body: string, read: Read): Promise<Answer> {
  const docker = rule.purl === "pkg:docker/library/rabbitmq";
  const tags = docker ? rule.vers.replace(/^vers:semver\//, "").split("|") : [];
  const wanted = docker ? tags[0]?.match(/^\d+\.\d+/)?.[0] : line(rule);
  if (!wanted || !rule.deadline || rule.replacement) return;
  const prose = body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const date = "(\\d{1,2} [A-Za-z]+ \\d{4})";
  const row = prose.match(new RegExp(` ${wanted.replace(".", "\\.")}\\.0 (?:Release Notes )+${date} ${date}`));
  const end = stated(row?.[2]?.replace("Sept", "Sep"));
  if (!end) return;
  if (docker) {
    // Every tag has to belong to the line and be one the official image publishes.
    const manifest = rule.sources.find((s) => s.url.endsWith("/library/rabbitmq"))?.url;
    if (
      !manifest ||
      !tags.every((tag) => tag === wanted || tag.startsWith(wanted + ".") || tag.startsWith(wanted + "-"))
    )
      return;
    const published = new Set(
      [...(await once(read, manifest)).matchAll(/^(?:Shared)?Tags: (.+)$/gm)].flatMap((m) => m[1]!.split(", ")),
    );
    if (!tags.every((tag) => published.has(tag))) return;
  }
  return verdict(tense(rule, /^end-of-(?:life|support)$/) && end === rule.deadline);
}

async function inspectAwsJava(rule: Rule, body: string, read: Read): Promise<Answer> {
  const artifact = rule.purl.match(/^pkg:maven\/com\.amazonaws\/(aws-java-sdk-[a-z0-9-]+)$/)?.[1];
  const ended = body.match(/AWS SDK for Java 1\.x reached end-of-support on (\w+ \d{1,2}, \d{4})/)?.[1];
  if (!artifact || !ended || rule.vers !== "vers:maven/>=1.0.0|<2.0.0") return;
  const metadata = await once(read, `https://repo1.maven.org/maven2/com/amazonaws/${artifact}/maven-metadata.xml`);
  if (!metadata.includes(`<artifactId>${artifact}</artifactId>`)) return;
  if (rule.replacement && rule.replacement !== "AWS SDK for Java 2.x") return;
  return verdict(rule.event === "end-of-support" && day(ended) === rule.deadline);
}

/** When GitHub stopped running each Node runtime, in the words of its own announcement. */
const runtimes: Record<string, { node: number; heading: RegExp; deadline: string }> = {
  "https://github.blog/changelog/2026-09-23-node-20-is-no-longer-available-in-github-actions/": {
    node: 20,
    heading: /Node 20 is no longer available in GitHub Actions/i,
    deadline: "2026-09-23",
  },
  "https://github.blog/changelog/2024-09-25-end-of-life-for-actions-node16/": {
    node: 16,
    heading: /End of life for Actions Node16/i,
    deadline: "2024-11-12",
  },
  "https://github.blog/changelog/2023-07-16-github-actions-removal-of-node12-from-the-actions-runner/": {
    node: 12,
    heading: /Removal of Node12 from the Actions Runner/i,
    deadline: "2023-08-14",
  },
};

/** A tag as three numbers, so that "v4" and "v4.0.0" name one release. */
const release = (tag: string) => {
  const [major = 0, minor = 0, patch = 0] = tag.replace(/^v/, "").split(".").map(Number);
  return `${major}.${minor}.${patch}`;
};

/** The announcement ends a runtime; each action's own pinned manifest says which runtime a release uses. */
async function inspectRuntime(rule: Rule, body: string, read: Read): Promise<Answer> {
  const ended = runtimes[rule.sources[0]!.url]!;
  const repo = rule.purl.match(/^pkg:github\/([^@]+)$/)?.[1];
  const next = rule.replacement?.match(/^([^@]+)@(v[\d.]+) or later$/);
  if (!repo || !next || next[1] !== repo || rule.event !== "end-of-support" || !ended.heading.test(body)) return;
  const prefix = `https://raw.githubusercontent.com/${repo}/`;
  const manifests = await Promise.all(
    rule.sources
      .map((source) => source.url)
      .filter((url) => url.toLowerCase().startsWith(prefix.toLowerCase()) && url.endsWith("/action.yml"))
      .map(async (url) => ({
        version: release(url.slice(prefix.length).split("/")[0]!),
        node: Number((await once(read, url)).match(/^\s+using:\s*["']?node(\d+)/m)?.[1]),
      })),
  );
  const old = manifests.filter(({ version }) => versContains(rule.vers, version));
  const successor = manifests.find(({ version }) => version === release(next[2]!));
  if (!old.length || !successor || !(successor.node > ended.node) || versContains(rule.vers, successor.version)) return;
  return verdict(rule.deadline === ended.deadline && old.every(({ node }) => node === ended.node));
}

/** The issue a rule cites can be a question; GitHub's own changelog, also cited, then states the removal. */
async function inspectMacosRemoval(rule: Rule, read: Read): Promise<Answer> {
  const release = rule.purl.match(/^pkg:generic\/github-runner\/macos-(\d+)$/)?.[1];
  const url = rule.sources.find((s) => /^https:\/\/github\.blog\/changelog\/[\w-]*macos/.test(s.url))?.url;
  if (!release || !url || rule.event !== "removed" || !rule.replacement) return;
  const text = (await once(read, url)).replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
  const stated = text.match(new RegExp(`macOS ${release} runner image will be removed on (\\d+)/(\\d+)/(\\d{4})`));
  const advice = text.match(/We recommend updating workflows to use ([^.]+)\./)?.[1];
  if (!stated || !advice?.split(/,\s*(?:or )?/).includes(rule.replacement)) return;
  const [, month, day_, year] = stated;
  return verdict(rule.deadline === `${year}-${month!.padStart(2, "0")}-${day_!.padStart(2, "0")}`);
}

/** MongoDB Server releases have their own table; the minor ones only appear under Atlas Auto Upgrade. */
async function inspectMongo(rule: Rule, _page: string, read: Read): Promise<Answer> {
  const wanted = line(rule);
  if (!wanted || rule.replacement || !/end-of-life$/.test(rule.event)) return;
  const parts = (await once(read, "https://www.mongodb.com/legal/support-policy/lifecycles")).split("<table");
  const under = (heading: string) =>
    parts.find((_, i) => {
      const before = parts[i - 1]?.split("</table>").at(-1);
      return before
        ?.replace(/<(style|script)[\s\S]*?<\/\1>/g, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .endsWith(heading);
    });
  for (const heading of ["MongoDB Server", "Atlas Auto Upgrade"]) {
    const table = under(heading);
    const cell = table && column("<table" + table, /^End of Life Date$/, (cells) => cells[0] === "MongoDB " + wanted);
    const end = stated(cell);
    if (end) return verdict(tense(rule, /^end-of-life$/) && end === rule.deadline);
  }
}

/** A runner notice states the date, and the line that tells users which label to move to. */
function inspectRunnerSuccessor(rule: Rule, body: string): Answer {
  const label = rule.replacement?.replace(/ or later$/, "");
  if (!label || !/^(?:macos|ubuntu|windows)-[\w.-]+$/.test(label)) return;
  const answer = inspectRunner(rule, body);
  if (answer !== "agree") return answer;
  const json = body.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  const notice = (JSON.parse(json!) as { articleBody?: string }).articleBody ?? "";
  const named = new RegExp(`(?<![\\w.-])${label.replaceAll(".", "\\.")}(?![\\w-]|\\.\\d)`);
  const moved = notice.split("\n").some((row) => /updated to|migrat/i.test(row) && named.test(row));
  return moved ? answer : undefined;
}

/** The release page states both ends in one sentence about the life cycle. */
function inspectDebian(rule: Rule, body: string): Answer {
  if (rule.replacement || rule.vers !== "vers:semver/>=13.0.0|<14.0.0") return;
  const text = body
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .replace(/(\d)(?:st|nd|rd|th)\b/g, "$1");
  if (!/The Debian 13 life cycle/.test(text)) return;
  const active = rule.event === "end-of-active-support";
  if (!active && rule.event !== "scheduled-end-of-life") return;
  const phrase = active ? /full Debian support, until (\w+ \d{1,2}, \d{4})/ : /\(LTS\), until (\w+ \d{1,2}, \d{4})/;
  const end = text.match(phrase)?.[1];
  return end ? verdict(day(end) === rule.deadline) : undefined;
}

function inspectAlpine(rule: Rule, body: string): Answer {
  const wanted = line(rule);
  if (!wanted || rule.replacement || !/end-of-life$/.test(rule.event)) return;
  const { release_branches: branches } = JSON.parse(body) as {
    release_branches: { rel_branch: string; eol_date?: string }[];
  };
  const end = branches.find(({ rel_branch: branch }) => branch === "v" + wanted)?.eol_date;
  return end ? verdict(tense(rule, /^end-of-life$/) && end === rule.deadline) : undefined;
}

function inspectPowershell(rule: Rule, body: string): Answer {
  const wanted = line(rule);
  if (!wanted || rule.event !== "end-of-life") return;
  const end = (version: string) =>
    column(body, /^End-of-support$/, (cells) => cells[0]?.replace(" (LTS)", "") === "PowerShell " + version);
  const date = day(end(wanted)?.replace(/^(\d\d)-(\w{3})-(\d{4})$/, "$1 $2 $3") ?? "");
  if (!date) return;
  if (date !== rule.deadline) return "disagree";
  if (!rule.replacement) return "agree";
  const next = rule.replacement.match(/^PowerShell ([\d.]+)(?: \(LTS\))? or later$/)?.[1];
  const later = next && day(end(next)?.replace(/^(\d\d)-(\w{3})-(\d{4})$/, "$1 $2 $3") ?? "");
  return later && later > date ? "agree" : undefined;
}

function inspectAks(rule: Rule, body: string): Answer {
  const wanted = line(rule);
  if (!wanted || rule.event !== "end-of-support") return;
  const row = (version: string) => (cells: string[]) => cells[0] === version;
  const end = stated(column(body, /^End of life$/, row(wanted)));
  if (!end) return;
  if (end !== rule.deadline) return "disagree";
  if (!rule.replacement) return "agree";
  const next = rule.replacement.match(/^Plan an upgrade to Azure Kubernetes Service ([\d.]+)\.$/)?.[1];
  return next && column(body, /^Kubernetes version$/, row(next)) ? "agree" : undefined;
}

/** "Every branch up to 3.10" ends on the day the newest of them does. */
function inspectPython(rule: Rule, body: string): Answer {
  const upper = rule.vers.match(/^vers:(?:pypi|semver)\/<3\.(\d+)(?:\.0)?$/)?.[1];
  const own = rule.vers.match(/^vers:semver\/>=3\.(\d+)\.0\|<3\.(\d+)\.0$/);
  const minor = upper ? Number(upper) - 1 : own && Number(own[2]) === Number(own[1]) + 1 ? Number(own[1]) : undefined;
  if (minor === undefined || !rule.deadline || !/end-of-life$/.test(rule.event)) return;
  const end = column(body, /^End of life$/, (cells) => cells[0] === "3." + minor);
  const month = end?.match(/^(\d{4})-(\d\d)$/);
  const date = month ? new Date(Date.UTC(+month[1]!, +month[2]!, 0)).toISOString().slice(0, 10) : day(end ?? "");
  return date ? verdict(tense(rule, /^end-of-life$/) && date === rule.deadline) : undefined;
}

/** "Every line up to 21" ends on the day the last of them does; the project's schedule lists each line's end. */
async function inspectNodeImage(rule: Rule, _page: string, read: Read): Promise<Answer> {
  const range = rule.vers.match(/^vers:semver\/(?:>=(\d+)\.0\.0\|)?<(\d+)\.0\.0$/);
  const next = rule.replacement?.match(/such as node:(\d+)$/)?.[1];
  if (!range || !next || !rule.deadline || !/end-of-life$/.test(rule.event)) return;
  const schedule = JSON.parse(
    await read("https://raw.githubusercontent.com/nodejs/Release/main/schedule.json"),
  ) as Record<string, { end: string }>;
  const ends = Object.entries(schedule)
    .filter(([line]) => /^v\d+$/.test(line))
    .filter(([line]) => +line.slice(1) >= +(range[1] ?? 0) && +line.slice(1) < +range[2]!)
    .map(([, { end }]) => end)
    .sort();
  const end = ends.at(-1);
  if (!end || !(schedule["v" + next]?.end! > end)) return;
  return verdict(tense(rule, /^end-of-life$/) && end === rule.deadline);
}

function inspectArchivedGem(rule: Rule, body: string): Answer {
  const gem = rule.purl.match(/^pkg:gem\/([^@]+)$/)?.[1];
  if (!gem || rule.deadline || rule.replacement || rule.event !== "end-of-life") return;
  const repository = JSON.parse(body) as { name?: string; archived?: boolean };
  if (repository.name?.toLowerCase() !== gem.toLowerCase() || typeof repository.archived !== "boolean") return;
  return verdict(repository.archived);
}

const inspectRunnerOrChangelog = async (rule: Rule, body: string, read: Read): Promise<Answer> =>
  inspectRunnerSuccessor(rule, body) ?? (await inspectMacosRemoval(rule, read));

type Inspect = (rule: Rule, body: string, read: Read) => Answer | Promise<Answer>;
const readers: Record<string, [purl: RegExp, inspect: Inspect]> = {
  "https://salsa.debian.org/debian/distro-info-data/-/raw/main/ubuntu.csv": [/^pkg:generic\/ubuntu$/, inspectUbuntu],
  "https://www.rabbitmq.com/release-information": [/^pkg:(?:generic|docker\/library)\/rabbitmq$/, inspectRabbitmq],
  "https://raw.githubusercontent.com/aws/aws-sdk-java/master/README.md": [
    /^pkg:maven\/com\.amazonaws\//,
    inspectAwsJava,
  ],
  ...Object.fromEntries(Object.keys(runtimes).map((url) => [url, [/^pkg:github\//, inspectRuntime]])),
  "https://www.debian.org/releases/trixie/": [/^pkg:generic\/debian$/, inspectDebian],
  "https://alpinelinux.org/releases.json": [/^pkg:(?:generic|docker\/library)\/alpine$/, inspectAlpine],
  "https://learn.microsoft.com/powershell/scripting/install/powershell-support-lifecycle": [
    /^pkg:github\/powershell\/powershell$/,
    inspectPowershell,
  ],
  "https://learn.microsoft.com/en-us/azure/aks/supported-kubernetes-versions": [/^pkg:generic\/azure-aks$/, inspectAks],
  "https://www.mongodb.com/legal/support-policy": [/^pkg:generic\/mongodb$/, inspectMongo],
  "https://nodejs.org/en/about/eol": [/^pkg:docker\/library\/node$/, inspectNodeImage],
  "https://devguide.python.org/versions/": [/^pkg:(?:github\/python\/cpython|docker\/library\/python)$/, inspectPython],
  "https://releases.electronjs.org/schedule": [/^pkg:npm\/electron$/, inspectElectron],
  "https://github.com/wagtail/wagtail/wiki/Release-schedule": [/^pkg:pypi\/wagtail$/, inspectWagtail],
  "https://docs.ansible.com/projects/ansible/latest/reference_appendices/release_and_maintenance.html": [
    /^pkg:pypi\/ansible(?:-core)?$/,
    inspectAnsible,
  ],
  "https://kubernetes.io/releases/": [/^pkg:github\/kubernetes\/kubernetes$/, inspectKubernetes],
};
const perlPolicy = /^https:\/\/raw\.githubusercontent\.com\/Perl\/perl5\/v[\d.]+\/pod\/perlpolicy\.pod$/;

/** Undefined leaves the rule to the next verifier. */
export async function verifyLines(rule: Rule, read: Read): Promise<Answer> {
  const url = rule.sources[0]!.url;
  const [purl, inspect] = perlPolicy.test(url)
    ? [/^pkg:generic\/perl$/, inspectPerl]
    : url.startsWith("https://github.com/actions/runner-images/issues/")
      ? [/^pkg:generic\/github-runner\//, inspectRunnerOrChangelog]
      : url.startsWith("https://api.github.com/repos/")
        ? [/^pkg:gem\//, inspectArchivedGem]
        : (readers[url] ?? []);
  if (!inspect || !purl!.test(rule.purl)) return;
  // A vendor that cannot be read leaves the rule to the next verifier.
  return once(read, url).then(
    (body) => inspect(rule, body, read),
    () => undefined,
  );
}
