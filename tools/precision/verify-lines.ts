// Independent readers for vendor pages that list one release line per row. They answer only when the page
// states the whole claim, including a successor; everything else stays unverified.
import type { RegistryV2Rule as Rule } from "../../src/registry.js";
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

const readers: Record<string, [purl: RegExp, inspect: (rule: Rule, body: string) => Answer]> = {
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
    (body) => inspect(rule, body),
    () => undefined,
  );
}
