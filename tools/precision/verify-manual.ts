import { parse, type DefaultTreeAdapterTypes } from "parse5";
import type { RegistryV2Rule as Rule } from "../../src/registry.js";
import type { Read, Verdict } from "./verify-registry.js";
import { column, day, inspectFunctions, line } from "./verify-scattered.js";

// Hand-written rules have no importer, so each one is read by the shape of the vendor page it cites.
// A page that does not say something is never a disagreement: only a different date or version is.
type Answer = Verdict | undefined;
type Node = DefaultTreeAdapterTypes.Node;

const verdict = (same: boolean): Verdict => (same ? "agree" : "disagree");

/** The first source shape that fits; used to group the rules nobody can check yet. */
const shapes: [string, RegExp][] = [
  ["runtime-api-docs", /^https:\/\/(nodejs\.org\/api|docs\.python\.org|peps\.python\.org|kubernetes\.io\/docs)\//],
  ["package-registry", /^https:\/\/(pypi\.org|packagist\.org|proxy\.golang\.org|release-catalog\.apache\.org)\//],
  ["announcement", /^https:\/\/(github\.blog|spring\.io\/blog|kubernetes\.io\/blog|[^/]+\/blog)\//],
  ["source-repository", /^https:\/\/(github\.com|raw\.githubusercontent\.com)\//],
  ["secondary", /^https:\/\/endoflife\.date\//],
];
export const shape = (rule: Pick<Rule, "sources">) =>
  shapes.find(([, url]) => url.test(rule.sources[0]!.url))?.[0] ?? "lifecycle-page";

/** The live page, then the copy of it the rule cites: some vendors refuse automated clients or drop old rows. */
async function vendor(rule: Rule, url: string, read: Read, check: (body: string) => Answer): Promise<Answer> {
  const archive = rule.sources.find((s) => s.url === url)?.archiveUrl;
  for (const at of [url, archive?.replace(/(\/web\/\d+)\//, "$1id_/")]) {
    if (!at) continue;
    const answer = await read(at)
      .then(check)
      .catch(() => undefined);
    if (answer) return answer;
  }
}
const cited = (rule: Rule, pattern: RegExp) => rule.sources.find((s) => pattern.test(s.url))?.url;

type Deprecation = { textRaw?: string; meta?: { changes?: { version: string | string[]; description: string }[] } };
function deprecations(node: Deprecation & { miscs?: Deprecation[]; modules?: Deprecation[] }): Deprecation[] {
  return [node, ...[...(node.miscs ?? []), ...(node.modules ?? [])].flatMap(deprecations)];
}

async function nodeSymbol(rule: Rule, read: Read): Promise<Answer> {
  const symbol = rule.id.match(/^nodejs\.symbol\.(.+)$/)?.[1]?.replace("async-hooks", "async_hooks");
  if (!symbol || !["removed", "deprecated"].includes(rule.event)) return;
  const title = new RegExp(
    `^DEP\\d{4}: (insecure )?\`?${symbol.replaceAll(".", "\\.")}(\\(\\))?\`?( constructor)?$`,
    "i",
  );
  // A second interval covers the gap between a backport and the next major that has the change.
  const version = rule.vers.match(/^vers:semver\/>=(\d+\.\d+\.\d+)(\|<\d+\.0\.0\|>=\d+\.0\.0)?$/)?.[1];
  const releases = JSON.parse(await read("https://nodejs.org/download/release/index.json")) as {
    version: string;
    date: string;
  }[];
  // The JSON edition of the cited page: the same document, with each change as data.
  const page = JSON.parse(await read("https://nodejs.org/api/deprecations.json")) as Deprecation;
  const found = deprecations(page).filter((entry) => title.test(entry.textRaw ?? ""));
  if (found.length !== 1) return;
  // Newest first. A revoked deprecation does not count, and neither does assigning a code.
  const changes = found[0]!.meta?.changes ?? [];
  const revoked = changes.findIndex((change) => /revoked/i.test(change.description));
  const state = rule.event === "removed" ? /^End-of-Life/ : /^(Documentation-only|Runtime|Application) deprecation/;
  const listed = (revoked < 0 ? changes : changes.slice(0, revoked))
    .filter((change) => state.test(change.description))
    .flatMap((change) => change.version)
    .map((name) => name.slice(1));
  if (!listed.length) return;
  // A backport puts one change in several lines: the claim starts at the lowest and is dated by the first to ship.
  const first = listed.sort((x, y) => x.localeCompare(y, "en", { numeric: true }))[0];
  const dates = releases.filter((r) => listed.includes(r.version.slice(1))).map((r) => r.date);
  return verdict(version === first && rule.deadline === dates.sort()[0]);
}

function walk(
  node: Node,
  match: (element: DefaultTreeAdapterTypes.Element) => boolean,
): DefaultTreeAdapterTypes.Element[] {
  const own = "tagName" in node && match(node) ? [node] : [];
  return [...own, ...("childNodes" in node ? node.childNodes.flatMap((child) => walk(child, match)) : [])];
}
const text = (node: Node): string =>
  "value" in node ? node.value : "childNodes" in node ? node.childNodes.map(text).join("") : "";
const id = (element: DefaultTreeAdapterTypes.Element) => element.attrs.find((a) => a.name === "id")?.value ?? "";

/** Whether "What's New" lists the module or symbol as removed, or newly deprecated, in that release. */
export function pythonListed(rule: Rule, page: string): boolean {
  const [, kind, name] = rule.id.match(/^python\.(module|symbol)\.(.+?)(?:\.removed)?$/) ?? [];
  if (!name) return false;
  const parts = name.replaceAll("-", "_").split(".");
  const wanted = parts.map((part) => new RegExp(`(?<![\\w])${part}(?![\\w])`));
  const top = rule.event === "removed" ? /^removed/ : /^(deprecated|new-deprecations)$/;
  return walk(parse(page), (e) => e.tagName === "section" && top.test(id(e))).some((section) => {
    // A removed module has its own section, or is one of the PEP 594 batteries.
    if (kind === "module")
      return walk(section, (e) => e.tagName === "section" && (id(e) === name || id(e).startsWith("pep-594"))).some(
        (s) => wanted[0]!.test(text(s)),
      );
    const pending = new Set(
      walk(section, (e) => e.tagName === "section" && id(e).startsWith("pending-removal")).flatMap((s) =>
        walk(s, () => true),
      ),
    );
    return walk(section, (e) => ["li", "p", "tr"].includes(e.tagName) && !pending.has(e)).some((block) =>
      wanted.every((part) => part.test(text(block))),
    );
  });
}

async function python(rule: Rule, read: Read): Promise<Answer> {
  const minor = rule.vers.match(/^vers:pypi\/>=(3\.\d+)$/)?.[1];
  if (!minor || !["removed", "deprecated"].includes(rule.event)) return;
  const final = new RegExp(`${minor.replace(".", "\\.")}\\.0 final: \\w+, (\\d{4}-\\d\\d-\\d\\d)`);
  let date: Answer;
  for (const { url } of rule.sources.filter((s) => /^https:\/\/peps\.python\.org\/pep-\d{4}\/$/.test(s.url)))
    date ??= await vendor(rule, url, read, (body) => {
      const found = body.match(final)?.[1];
      return found ? verdict(found === rule.deadline) : undefined;
    });
  if (date !== "agree") return date;
  const notes = `https://docs.python.org/3/whatsnew/${minor}.html`;
  return vendor(rule, notes, read, (body) => (pythonListed(rule, body) ? "agree" : undefined));
}

/** The removal guide states each API, its kinds and the release that stopped serving it in one sentence. */
export function kubernetesRemoval(rule: Rule, guide: string): string | undefined {
  const [, group, kind] = rule.purl.match(/^pkg:generic\/kubernetes\/([^/]+)\/(\w+)$/) ?? [];
  const api = rule.title.match(new RegExp(`${group?.replaceAll(".", "\\.")}/(v\\d+(?:alpha|beta)\\d+)`));
  if (!kind || !api) return;
  const prose = guide.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
  const claims = prose.matchAll(
    /The ([^:]{1,120}?) API versions? of ([\w, ]{1,200}?) (?:is|are) no longer served as of v1\.(\d+)/g,
  );
  for (const [, apis, kinds, minor] of claims)
    if (apis!.split(/,? and |, | /).includes(api[0]) && kinds!.split(/,? and |, /).includes(kind)) return minor;
}

async function kubernetes(rule: Rule, read: Read): Promise<Answer> {
  const [, major, stage, step] = rule.title.match(/\/v(\d+)(alpha|beta)(\d+)/) ?? [];
  if (!major || rule.event !== "removed") return;
  let minor: string | undefined;
  const guide = "https://kubernetes.io/docs/reference/using-api/deprecation-guide/";
  await vendor(rule, guide, read, (body) => ((minor = kubernetesRemoval(rule, body)) ? "agree" : undefined));
  const announcement = cited(
    rule,
    new RegExp(
      `^https://kubernetes\\.io/blog/[\\d/]+/kubernetes-(v1-${minor}-release|1-${minor}-release-announcement)/$`,
    ),
  );
  if (!minor || !announcement) return;
  return vendor(rule, announcement, read, (body) => {
    const published = body.match(/article:published_time["']? content=["']?(\d{4}-\d\d-\d\d)/)?.[1];
    if (!published) return;
    return verdict(rule.deadline === published && rule.vers === `vers:semver/${major}.0.0-${stage}.${step}`);
  });
}

async function appEngine(rule: Rule, read: Read): Promise<Answer> {
  const runtime = rule.purl.match(/^pkg:generic\/google-appengine-runtime\/(.+)$/)?.[1];
  const url = "https://cloud.google.com/appengine/docs/standard/lifecycle/support-schedule";
  if (!runtime || rule.event !== "end-of-support" || rule.vers !== "vers:semver/*") return;
  return vendor(rule, url, read, (body) => {
    const cell = column(body, /^End of support$/, (cells) => cells.includes(runtime));
    const date = cell?.match(/\d{4}-\d\d-\d\d/)?.[0];
    return date ? verdict(date === rule.deadline) : undefined;
  });
}

async function pypi(rule: Rule, read: Read): Promise<Answer> {
  const name = rule.purl.match(/^pkg:pypi\/([\w.-]+)$/)?.[1];
  // A dated claim needs a dated statement, which the project metadata does not carry.
  if (!name || rule.vers !== "vers:pypi/*" || rule.deadline) return;
  if (rule.event !== "deprecated" && rule.event !== "end-of-life") return;
  const simple = JSON.parse(
    await read(`https://pypi.org/simple/${name}/?format=application/vnd.pypi.simple.v1+json`),
  ) as {
    "project-status"?: { status?: string };
  };
  const status = simple["project-status"]?.status;
  if (status === "archived" || status === "deprecated") return "agree";
  const { info } = JSON.parse(await read(`https://pypi.org/pypi/${name}/json`)) as {
    info: { classifiers: string[]; description: string };
  };
  if (rule.event === "end-of-life" && info.classifiers.includes("Development Status :: 7 - Inactive")) return "agree";
  return pypiStates(name, rule.event, info.description) ? "agree" : undefined;
}

/** A sentence in which the project says it of itself, by name or as "this package". */
export function pypiStates(name: string, event: string, description: string) {
  const says = event === "deprecated" ? /\bdeprecated\b/i : /no longer (actively )?(maintained|supported)/i;
  const itself = new RegExp(
    `\\bthis (package|project|library)\\b|(?<![\\w-])${name.replaceAll(".", "\\.")}(?![\\w-])`,
    "i",
  );
  return description
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .split(/(?<=[.!])\s+|\n/)
    .some((sentence) => says.test(sentence) && itself.test(sentence));
}

async function packagist(rule: Rule, read: Read): Promise<Answer> {
  const name = rule.purl.match(/^pkg:composer\/(.+)$/)?.[1];
  if (!name || rule.event !== "deprecated" || rule.vers !== "vers:composer/*" || rule.deadline) return;
  const { package: found } = JSON.parse(await read(`https://packagist.org/packages/${name}.json`)) as {
    package: { name: string; abandoned?: boolean | string };
  };
  if (found.name !== name || found.abandoned === undefined) return;
  const successor = typeof found.abandoned === "string" ? found.abandoned : undefined;
  return verdict(!!found.abandoned && (!successor || rule.replacement === successor));
}

// Only the latest stable release gets fixes, so a line ends the day the next one ships.
async function dart(rule: Rule, read: Read): Promise<Answer> {
  const release = line(rule);
  const [major, minor] = release?.split(".").map(Number) ?? [];
  if (rule.purl !== "pkg:generic/dart" || rule.event !== "end-of-support" || minor === undefined) return;
  const policy = await vendor(rule, "https://dart.dev/security", read, (body) =>
    /security updates for the version of Dart currently for the most recent stable Dart release/.test(
      body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "),
    )
      ? "agree"
      : undefined,
  );
  if (!policy) return;
  const version = `${major}\\.${minor + 1}\\.0`;
  // The cited changelog page first: the SDK's own CHANGELOG.md can date the same release differently.
  const cited = await vendor(rule, "https://dart.dev/changelog", read, (body) => {
    const found = body.match(new RegExp(`data-version="${version}" data-releasedate="(\\d{4}-\\d\\d-\\d\\d)"`))?.[1];
    return found ? verdict(found === rule.deadline) : undefined;
  });
  if (cited) return cited;
  const changes = await read("https://raw.githubusercontent.com/dart-lang/sdk/main/CHANGELOG.md");
  const next = changes.match(
    new RegExp(`^## ${version}(?: - |\\s+\\*\\*Released on:\\*\\*\\s+)(\\d{4}-\\d\\d-\\d\\d)`, "m"),
  )?.[1];
  return next ? verdict(rule.deadline === next) : undefined;
}

type Table = { purl: string; url: string; event: RegExp; label: RegExp; heading: (rule: Rule) => RegExp };
const tables: Table[] = [
  {
    purl: "pkg:generic/php",
    url: "https://www.php.net/eol.php",
    event: /^end-of-life$/,
    label: /^(\d+\.\d+)$/,
    heading: () => /^Date$/,
  },
  {
    purl: "pkg:generic/php",
    url: "https://www.php.net/supported-versions.php",
    event: /^scheduled-end-of-life$/,
    label: /^(\d+\.\d+)$/,
    heading: () => /^Security Support Until$/,
  },
  {
    purl: "pkg:github/powershell/powershell",
    url: "https://learn.microsoft.com/powershell/scripting/install/powershell-support-lifecycle",
    event: /^end-of-life$/,
    label: /^PowerShell (\d+\.\d+)\b/,
    heading: () => /^End-of-support$/,
  },
  {
    purl: "pkg:github/redis/redis",
    url: "https://redis.io/docs/latest/operate/oss_and_stack/install/version-mgmt/",
    event: /end-of-life$/,
    label: /^Redis (\d+\.\d+)$/,
    heading: () => /^EOL Date$/,
  },
  {
    purl: "pkg:generic/azure-aks",
    url: "https://learn.microsoft.com/en-us/azure/aks/supported-kubernetes-versions",
    event: /end-of-(life|support)$/,
    label: /^(\d+\.\d+)$/,
    // Long-term support has its own end date, in its own table.
    heading: (rule) => (/long-term/i.test(rule.title) ? /^LTS End of life$/ : /^End of life$/),
  },
];

async function table(rule: Rule, read: Read): Promise<Answer> {
  const release = line(rule);
  if (!release || !rule.deadline) return;
  for (const page of tables) {
    if (rule.purl !== page.purl || !page.event.test(rule.event) || !cited(rule, new RegExp(`^${page.url}$`))) continue;
    const answer = await vendor(rule, page.url, read, (body) => {
      const cell = column(body, page.heading(rule), (cells) => cells[0]?.match(page.label)?.[1] === release);
      // "08-May-2022" and "6 Dec 2021 (5 years ago)" are both one date.
      const date =
        cell &&
        day(
          cell
            .replace(/\(.*\)/, "")
            .trim()
            .replace(/^(\d\d)-(\w{3})-(\d{4})$/, "$1 $2 $3"),
        );
      return date ? verdict(date === rule.deadline) : undefined;
    });
    if (answer) return answer;
  }
}

const readers = [nodeSymbol, python, kubernetes, appEngine, pypi, packagist, dart, table];

/** Undefined leaves the rule to the next verifier. */
export async function verifyManual(rule: Rule, read: Read): Promise<Answer> {
  if (rule.provenance.importer) return;
  const functions = "https://cloud.google.com/functions/docs/runtime-support";
  if (rule.purl.startsWith("pkg:generic/google-cloud-functions-runtime/"))
    return vendor(rule, functions, read, (body) => inspectFunctions(rule, body));
  for (const reader of readers) {
    const answer = await reader(rule, read).catch(() => undefined);
    if (answer) return answer;
  }
}
