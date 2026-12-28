// Independent readers for vendor pages that list one release line per row. They answer only when the page
// states the whole claim, including a successor; everything else stays unverified.
import type { RegistryV2Rule as Rule } from "../../src/registry.js";
import { versContains } from "../../src/vers.js";
import { once } from "./verify-frameworks.js";
import type { Read, Verdict } from "./verify-registry.js";
import { column, day, line } from "./verify-scattered.js";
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

/** The announcement ends Node 20; each action's own pinned manifest says which runtime a release uses. */
async function inspectNode20(rule: Rule, body: string, read: Read): Promise<Answer> {
  const repo = rule.purl.match(/^pkg:github\/([^@]+)$/)?.[1];
  const next = rule.replacement?.match(/^([^@]+)@(v[\d.]+) or later$/);
  if (!repo || !next || next[1] !== repo || rule.event !== "end-of-support") return;
  if (!body.includes("Node 20 is no longer available in GitHub Actions")) return;
  const prefix = `https://raw.githubusercontent.com/${repo}/`;
  const runtimes = await Promise.all(
    rule.sources
      .map((source) => source.url)
      .filter((url) => url.toLowerCase().startsWith(prefix.toLowerCase()) && url.endsWith("/action.yml"))
      .map(async (url) => ({
        tag: url.slice(prefix.length).split("/")[0]!,
        node: (await once(read, url)).match(/^\s+using:\s*["']?(node\d+)/m)?.[1],
      })),
  );
  const old = runtimes.filter(({ tag }) => tag !== next[2]);
  const successor = runtimes.find(({ tag }) => tag === next[2]);
  const inside = (tag: string) => {
    const [major = 0, minor = 0, patch = 0] = tag.slice(1).split(".").map(Number);
    return versContains(rule.vers, `${major}.${minor}.${patch}`);
  };
  if (!old.length || !old.every(({ tag }) => inside(tag)) || successor?.node !== "node24" || inside(next[2]!)) return;
  return verdict(rule.deadline === "2026-09-23" && old.every(({ node }) => node === "node20"));
}

type Inspect = (rule: Rule, body: string, read: Read) => Answer | Promise<Answer>;
const readers: Record<string, [purl: RegExp, inspect: Inspect]> = {
  "https://salsa.debian.org/debian/distro-info-data/-/raw/main/ubuntu.csv": [/^pkg:generic\/ubuntu$/, inspectUbuntu],
  "https://www.rabbitmq.com/release-information": [/^pkg:(?:generic|docker\/library)\/rabbitmq$/, inspectRabbitmq],
  "https://raw.githubusercontent.com/aws/aws-sdk-java/master/README.md": [
    /^pkg:maven\/com\.amazonaws\//,
    inspectAwsJava,
  ],
  "https://github.blog/changelog/2026-09-23-node-20-is-no-longer-available-in-github-actions/": [
    /^pkg:github\//,
    inspectNode20,
  ],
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
  const [purl, inspect] = perlPolicy.test(url) ? [/^pkg:generic\/perl$/, inspectPerl] : (readers[url] ?? []);
  if (!inspect || !purl!.test(rule.purl)) return;
  // A vendor that cannot be read leaves the rule to the next verifier.
  return once(read, url).then(
    (body) => inspect(rule, body, read),
    () => undefined,
  );
}
