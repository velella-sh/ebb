import { extensionClaim } from "../../importers/browser-extensions.js";
import { actionClaim } from "./actions.js";
import { runnerClaim } from "./runner.js";
import { nodeDeprecationClaim, nodeDeprecationNames } from "./node-deprecation.js";
import { libraryApiClaim } from "../../importers/library-api-removals.js";
import { runtimeApiClaim } from "../../importers/runtime-api-removals.js";
import { webApiClaim } from "../../importers/web-api-removals.js";
import { monthEnd } from "../../importers/managed-calendars.js";
import { parsePurl } from "../../../src/purl.js";
import { isIsoDate, type LifecycleEvent, type RegistryV2Rule } from "../../../src/registry.js";
import { parseVers, versContains, versionScheme } from "../../../src/vers.js";
import { kubernetesRuleVersion } from "../../../src/rule-versions.js";
import { KUBERNETES_DEPRECATION_GUIDE_URL, parseKubernetesDeprecationGuide } from "../../importers/kubernetes-1.js";
import { GATE_FOLDER, gateRemovals, readGate } from "../../importers/kubernetes-gates.js";
import { locate } from "../../vendor-drift/extract.js";
import { pageText } from "../../vendor-drift/content.js";
import type { Locators, Target } from "../../vendor-drift/locator.js";
import { officialDocument } from "../../sources/source-independence.js";
import type { Capture } from "./claim.js";
import { supportTable } from "../../importers/security-md.js";
import { policyRules, releasesUrl, rollingPolicyOf } from "../../importers/support-policies.js";
import { osReleaseUrl } from "../../importers/os-releases.js";
import { vendorPhasePair } from "../../importers/vendor-lines.js";
import { PAGE_URL as APPLE_PAGE_URL, parseNotices } from "../../importers/apple-submission-rules.js";
import { serverVendorSuccessor, vendorDistroSuccessor, vendorFeedClaim } from "./vendor-feed.js";

const wording: Record<LifecycleEvent, RegExp> = {
  deprecated: /\bdeprecat(?:ed|ion)\b/i,
  "end-of-support": /\b(?:end of (?:standard )?support|no longer supported|support ended)\b/i,
  "end-of-life": /\b(?:end of life|eol|unsupported|final release)\b/i,
  removed: /\b(?:removed|removal)\b/i,
  "scheduled-end-of-life": /\b(?:end of (?:life|(?:standard )?support)|eol|deprecation date|support ends)\b/i,
  "end-of-active-support": /\b(?:active support|full support|bugfix|bug fixes)\b/i,
  "end-of-extended-support": /\bextended support\b/i,
};

function describesRange(rule: RegistryV2Rule, targets: readonly Target[]): boolean {
  const range = parseVers(rule.vers);
  const component = parsePurl(rule.purl);
  if (range.all) return targets.length === 1 && targets[0]?.line.toLowerCase() === component.name.toLowerCase();
  const lines = targets.map((target) => target.releaseLine ?? /\bv?(\d+(?:\.\d+){0,2})\b/.exec(target.line)?.[1]);
  if (lines.some((line) => !line)) return false;
  const values = [...new Set(lines as string[])];
  const compare = versionScheme(range.scheme).compare;
  const prefix = range.scheme === "golang" ? "v" : "";
  const full = (value: string) => prefix + [...value.split("."), "0", "0"].slice(0, 3).join(".");
  try {
    if (range.constraints.every(({ comparator }) => comparator === "=")) {
      return range.constraints.every(({ version }) => values.some((line) => compare(version, full(line)) === 0));
    }
    const intervals = values
      .filter((line) => /^\d+(?:\.\d+)?$/.test(line))
      .map((line) => {
        const parts = line.split(".").map(Number);
        parts[parts.length - 1]! += 1;
        return { from: full(line), to: full(parts.join(".")) };
      })
      .sort((a, b) => compare(a.from, b.from));
    const merged: typeof intervals = [];
    for (const interval of intervals) {
      const previous = merged.at(-1);
      if (previous && compare(interval.from, previous.to) <= 0) {
        if (compare(interval.to, previous.to) > 0) previous.to = interval.to;
      } else {
        merged.push(interval);
      }
    }
    // A grouped "<X" range needs every dated line in the vendor's blocks and the newest one ending at X.
    const [only, ...more] = range.constraints;
    const dated = Object.keys(rule.releaseLineDeadlines ?? {});
    if (only?.comparator === "<" && more.length === 0 && dated.length > 0) {
      const newest = merged.at(-1);
      return !!newest && dated.every((line) => values.includes(line)) && compare(only.version, newest.to) === 0;
    }
    return (
      range.constraints.length === merged.length * 2 &&
      range.constraints.every(({ comparator, version }, index) => {
        const boundary = merged[Math.floor(index / 2)]!;
        return index % 2 === 0
          ? comparator === ">=" && compare(version, boundary.from) === 0
          : // Maven sorts "-alpha" first among a release's previews, so that bound leaves the next line out entirely.
            comparator === "<" &&
              (compare(version, boundary.to) === 0 || (range.scheme === "maven" && version === `${boundary.to}-alpha`));
      })
    );
  } catch {
    return false;
  }
}

function kubernetesFeatureGateClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  if (rule.event !== "removed" || !rule.purl.startsWith("pkg:generic/kubernetes/feature-gate/")) return;
  for (const { url, archiveUrl } of rule.sources) {
    const prefix = "https://github.com/kubernetes/website/blob/";
    if (!url.startsWith(prefix)) continue;
    const [sha, ...path] = url.slice(prefix.length).split("/");
    const file = path.at(-1);
    if (!sha || !/^[a-f0-9]{40}$/u.test(sha) || !file || path.slice(0, -1).join("/") !== GATE_FOLDER) continue;
    const raw = `https://raw.githubusercontent.com/kubernetes/website/${sha}/${path.join("/")}`;
    if (archiveUrl && archiveUrl !== raw) continue;
    const pin = captures.get(archiveUrl ?? url);
    if (!pin) continue;
    try {
      const gate = readGate(file, pin.body);
      if (!gate || rule.purl !== `pkg:generic/kubernetes/feature-gate/${gate.name}`) continue;
      const [removal] = gateRemovals({ websiteCommit: sha, gates: [gate] });
      if (!removal?.announcement || removal.reason || rule.vers !== `vers:semver/>=${removal.release}.0`) continue;
      const source = rule.sources.find(({ url }) => url === removal.announcement?.url);
      const dated = source && captures.get(source.archiveUrl ?? source.url);
      const dates = [
        ...(dated?.body.matchAll(
          /<meta\s+property=["']article:published_time["']\s+content=["'](\d{4}-\d{2}-\d{2})T[^"']+["'][^>]*>/giu,
        ) ?? []),
      ];
      const date =
        dates.length === 1 &&
        dates[0]?.[1] === removal.announcement.date &&
        rule.deadline === removal.announcement.date;
      return { location: `${pin.url} and ${source?.url ?? removal.announcement.url}`, date, authoritative: date };
    } catch {
      continue;
    }
  }
}

function angularSupportClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  if (rule.purl !== "pkg:npm/%40angular/core" || rule.event !== "end-of-support" || !rule.deadline) return;
  const major = /^vers:npm\/>=(\d+)\.0\.0-0\|<(\d+)\.0\.0-0$/u.exec(rule.vers);
  if (!major || Number(major[2]) !== Number(major[1]) + 1) return;
  const currentUrl = "https://raw.githubusercontent.com/angular/angular/main/adev/src/content/reference/releases.md";
  if (!rule.sources.some(({ url }) => url === currentUrl)) return;
  const current = captures.get(currentUrl);
  const ended = /^.*Angular versions v(\d+) to v(\d+) are no longer supported\./mu.exec(current?.body ?? "");
  if (!current || !ended || Number(major[1]) < Number(ended[1]) || Number(major[1]) > Number(ended[2])) return;
  if (current.at <= rule.deadline) return;
  for (const { url, archiveUrl } of rule.sources) {
    if (!/^https:\/\/v\d+\.angular\.dev\/reference\/releases$/u.test(url)) continue;
    const history = captures.get(archiveUrl ?? url);
    if (!history) continue;
    const [match] = locate(history.body, {
      kind: "html-table",
      lineHeader: "Version",
      dateHeader: "LTS ends",
      targets: [{ ruleId: rule.id, line: `^${major[1]}.0.0` }],
    });
    if (!match || !("dates" in match) || match.dates?.length !== 1 || match.dates[0]?.iso !== rule.deadline) continue;
    return { location: `${current.url} and ${history.url}`, date: true, authoritative: true };
  }
}

const appService = "pkg:generic/azure-app-service/dotnet";
const entityFrameworkSupport =
  "https://raw.githubusercontent.com/dotnet/EntityFramework.Docs/live/entity-framework/efcore-and-ef6/support.md";
const dotnetIndex = "https://raw.githubusercontent.com/dotnet/core/main/release-notes/releases-index.json";
const appPolicy = "https://learn.microsoft.com/en-us/azure/app-service/language-support-policy";
const appQuickstart = "https://learn.microsoft.com/en-us/azure/app-service/quickstart-dotnetcore";
const pipelineImage = "pkg:generic/azure-pipelines/macos-image";
const pipelineInventory = "https://learn.microsoft.com/en-us/azure/devops/pipelines/agents/hosted?view=azure-devops";
const lambdaPrefix = "pkg:generic/aws-lambda-runtime/";
const lambdaRuntimes = "https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html";
const lambdaPolicy = "https://docs.aws.amazon.com/lambda/latest/dg/runtime-support-policy.html";
const nodeSchedule = "https://raw.githubusercontent.com/nodejs/Release/main/schedule.json";
const googleAppEngine = "pkg:generic/google-appengine-runtime/";
const googleFunctions = "pkg:generic/google-cloud-functions-runtime/";
const googleRuntimeSchedules = [
  [googleAppEngine, "https://cloud.google.com/appengine/docs/standard/lifecycle/support-schedule", "End of support"],
  [googleFunctions, "https://cloud.google.com/functions/docs/runtime-support", "Deprecation"],
] as const;
const postgresPolicy = "https://www.postgresql.org/support/versioning/";
const rubyBranches = "https://www.ruby-lang.org/en/downloads/branches/";
const susePolicy = "https://www.suse.com/lifecycle/";
const alpinePolicy = "https://alpinelinux.org/releases/";
const redisPolicy = "https://redis.io/docs/latest/operate/oss_and_stack/install/version-mgmt/";
const phpPolicy = "https://www.php.net/supported-versions.php";
const phpRetired = "https://www.php.net/eol.php";
const pythonVersions = "https://devguide.python.org/versions/";
const cpython = "pkg:github/python/cpython";

const lastDayOfMonth = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);

// The devguide lists a released line with an exact first release day and an end-of-life month.
function supportedPythonLine(
  rule: RegistryV2Rule,
  range: string,
  today: string,
  captures: ReadonlyMap<string, Capture>,
) {
  const [, line, minor, next] = /^vers:pypi\/>=(3\.(\d+))\|<3\.(\d+)$/u.exec(range) ?? [];
  const page = citedCapture(rule, pythonVersions, captures, true);
  if (!page || !line || Number(next) !== Number(minor) + 1) return false;
  const cell = (header: string) => exactTableCell(page.body, rule.id, "Branch", header, line)?.dates;
  const released = cell("First release");
  const end = cell("End of life");
  return (
    released?.length === 1 &&
    released[0]!.precision === "day" &&
    released[0]!.iso <= today &&
    end?.length === 1 &&
    end[0]!.precision === "month" &&
    lastDayOfMonth(end[0]!.iso) >= today
  );
}

function citedCapture(rule: RegistryV2Rule, url: string, captures: ReadonlyMap<string, Capture>, historical = false) {
  const citation = rule.sources.find((source) => source.url === url);
  return citation && captures.get(historical ? (citation.archiveUrl ?? url) : url);
}

const kubernetesGuides = new WeakMap<Capture, ReturnType<typeof parseKubernetesDeprecationGuide>["rules"]>();

function kubernetesApiRemoval(rule: RegistryV2Rule, guide: Capture) {
  if (rule.event !== "removed" || !rule.purl.startsWith("pkg:generic/kubernetes/")) return;
  const cached = kubernetesGuides.get(guide);
  const rules = cached ?? parseKubernetesDeprecationGuide(guide.body).rules;
  if (!cached) kubernetesGuides.set(guide, rules);
  const matches = rules.filter((draft) => draft.purl === rule.purl && draft.vers === rule.vers);
  if (matches.length === 1) return { removal: matches[0]!, removals: rules };
}

function kubernetesApiClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  const guide = citedCapture(rule, KUBERNETES_DEPRECATION_GUIDE_URL, captures, true);
  if (!guide) return;
  const match = kubernetesApiRemoval(rule, guide);
  const release = match?.removal.sources[1];
  if (!match || !release) return;
  const announcement = citedCapture(rule, release.url, captures, true);
  if (!announcement) return;
  const dates = [
    ...announcement.body.matchAll(
      /<meta\s+property=["']article:published_time["']\s+content=["'](\d{4}-\d{2}-\d{2})T[^"']+["'][^>]*>/giu,
    ),
  ];
  const date = dates.length === 1 && dates[0]?.[1] === rule.deadline && rule.deadline === match.removal.deadline;
  return { location: `${guide.url} and ${announcement.url}`, date, authoritative: date };
}

function dotnetChannel(capture: Capture, line: string) {
  try {
    const releases = JSON.parse(capture.body)["releases-index"];
    const matches = releases.filter((release: Record<string, unknown>) => release["channel-version"] === line);
    return matches.length === 1 ? matches[0] : undefined;
  } catch {
    return undefined;
  }
}

function appServiceSupportClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  if (rule.purl !== appService || rule.event !== "end-of-support" || !rule.deadline) return;
  const major = /^vers:semver\/>=(\d+)\.0\.0\|<(\d+)\.0\.0$/u.exec(rule.vers);
  if (!major || Number(major[2]) !== Number(major[1]) + 1) return;
  const index = citedCapture(rule, dotnetIndex, captures, true);
  const policy = citedCapture(rule, appPolicy, captures, true);
  if (
    !index ||
    !policy ||
    !pageText(policy.body).includes("App Service follows community support timelines for the lifecycle of the runtime.")
  )
    return;
  const channel = dotnetChannel(index, `${major[1]}.0`);
  if (channel?.["support-phase"] !== "eol" || channel["eol-date"] !== rule.deadline) return;
  return { location: `${policy.url} and ${index.url}`, date: true, authoritative: true };
}

function exactTableCell(body: string, id: string, lineHeader: string, dateHeader: string, line: string) {
  const [match] = locate(body, {
    kind: "html-table",
    lineHeader,
    dateHeader,
    targets: [{ ruleId: id, line }],
  });
  return match && "block" in match ? match : undefined;
}

function lambdaDate(body: string, id: string, runtime: string) {
  const found = exactTableCell(body, id, "Identifier", "Deprecation date", runtime);
  return found?.dates?.length === 1 ? found.dates[0]?.iso : undefined;
}

function lambdaSupportClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  if (!rule.purl.startsWith(lambdaPrefix) || !parseVers(rule.vers).all || !rule.deadline) return;
  if (
    !(["end-of-support", "end-of-life", "scheduled-end-of-life", "deprecated"] as const).some(
      (event) => event === rule.event,
    )
  )
    return;
  const policy = citedCapture(rule, lambdaPolicy, captures, true);
  if (
    !policy ||
    !pageText(policy.body).includes("functions using that runtime are no longer eligible for technical support")
  )
    return;
  const runtime = rule.purl.slice(lambdaPrefix.length);
  const sources = [policy, citedCapture(rule, lambdaRuntimes, captures, true)].filter((source) => source !== undefined);
  const dates = sources.map(({ body }) => lambdaDate(body, rule.id, runtime)).filter((date) => date !== undefined);
  if (new Set(dates).size !== 1) return;
  return {
    location: sources.map(({ url }) => url).join(" and "),
    date: dates[0] === rule.deadline,
    authoritative: true,
  };
}

function googleFunctionsClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  if (!rule.purl.startsWith(googleFunctions) || !parseVers(rule.vers).all || rule.event !== "end-of-life") return;
  const schedule = citedCapture(rule, googleRuntimeSchedules[1][1], captures, true);
  if (!schedule) return;
  const runtime = rule.purl.slice(googleFunctions.length);
  const result = exactTableCell(schedule.body, rule.id, "Runtime ID", "Decommission", runtime);
  if (!result?.dates?.length || result.dates.length !== 1) return;
  const [date] = result.dates;
  if (!date) return;
  return {
    location: `${schedule.url}: ${result.block}`,
    date:
      date.precision === "month"
        ? rule.endOfLifeMonth === date.iso && !!rule.deadline && monthEnd(date.text) === rule.deadline
        : date.precision === "day" && rule.endOfLifeMonth === undefined && date.iso === rule.deadline,
    authoritative: true,
  };
}

function postgresMajor(range: string) {
  const parsed = /^(?:vers:semver\/>=(\d+)\.0\.0\|<(\d+)\.0\.0(?:-0)?|vers:intdot\/>=(\d+)\|<(\d+))$/u.exec(range);
  if (!parsed) return;
  const low = parsed[1] ?? parsed[3];
  const high = parsed[2] ?? parsed[4];
  return Number(high) === Number(low) + 1 ? low : undefined;
}

function postgresSupportClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  if (
    (rule.purl !== "pkg:generic/postgresql" && rule.purl !== "pkg:docker/library/postgres") ||
    !rule.deadline ||
    !["end-of-life", "scheduled-end-of-life"].some((event) => event === rule.event)
  )
    return;
  const calendar = citedCapture(rule, postgresPolicy, captures, true);
  const major = postgresMajor(rule.vers);
  if (!calendar || !major) return;
  const result = exactTableCell(calendar.body, rule.id, "Version", "Final Release", major);
  if (result?.dates?.length !== 1) return;
  return {
    location: `${calendar.url}: ${result.block}`,
    date: result.dates[0]?.iso === rule.deadline,
    authoritative: true,
  };
}

function minorBranch(range: string) {
  const line = /^vers:semver\/>=(\d+)\.(\d+)\.0\|<(\d+)\.(\d+)\.0$/u.exec(range);
  if (!line || line[1] !== line[3] || Number(line[4]) !== Number(line[2]) + 1) return;
  return `${line[1]}.${line[2]}`;
}

function dotnetSupportClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  if (
    rule.purl !== "pkg:generic/dotnet" ||
    (rule.event !== "end-of-support" && rule.event !== "scheduled-end-of-life") ||
    !rule.deadline
  )
    return;
  const channel = minorBranch(rule.vers);
  const index = citedCapture(rule, dotnetIndex, captures, true);
  if (!channel || !index) return;
  const release = dotnetChannel(index, channel);
  if (!release || !["active", "maintenance", "eol"].includes(release["support-phase"])) return;
  if (rule.event === "scheduled-end-of-life" && release["support-phase"] === "eol") return;
  const end = release["eol-date"];
  if (!isIsoDate(end)) return;
  return {
    location: `${index.url}: .NET ${channel} | End of support: ${end}`,
    date: end === rule.deadline,
    authoritative: true,
  };
}

function entityFrameworkSupportClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  if (rule.purl !== "pkg:nuget/EntityFramework" || rule.event !== "end-of-support" || rule.deadline) return;
  const line = /^vers:nuget\/>=6\.(\d+)\.0\|<6\.(\d+)\.0-0$/u.exec(rule.vers);
  if (!line || Number(line[2]) !== Number(line[1]) + 1) return;
  const policy = citedCapture(rule, entityFrameworkSupport, captures, true);
  if (!policy) return;
  const claims = [
    ...policy.body.matchAll(/^Versions (6\.\d+(?:(?:,|, and| and) 6\.\d+)*) are no longer supported\.$/gmu),
  ];
  if (claims.length !== 1 || !claims[0]?.[1]?.match(/6\.\d+/gu)?.includes(`6.${line[1]}`)) return;
  return {
    location: `${policy.url}: Entity Framework 6.${line[1]} is no longer supported`,
    date: false,
    authoritative: true,
  };
}

// The EF Core table marks a finished line "Expired <date>" and uses no other end-of-support wording.
function efCoreSupportClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  if (rule.purl !== "pkg:nuget/Microsoft.EntityFrameworkCore" || rule.event !== "end-of-support" || !rule.deadline)
    return;
  const [, major, minor, nextMajor, nextMinor] =
    /^vers:nuget\/>=(\d+)\.(\d+)\.0\|<(\d+)\.(\d+)\.0-0$/u.exec(rule.vers) ?? [];
  if (major === undefined || nextMajor !== major || Number(nextMinor) !== Number(minor) + 1) return;
  const page = citedCapture(rule, "https://learn.microsoft.com/en-us/ef/core/what-is-new/", captures, true);
  if (!page) return;
  const row = exactTableCell(page.body, rule.id, "Release", "Supported until", `EF Core ${major}.${minor}`);
  if (!row?.block?.includes("Supported until: Expired ") || row.dates?.length !== 1) return;
  return { location: `${page.url}: ${row.block}`, date: row.dates[0]!.iso === rule.deadline, authoritative: true };
}

// Spring publishes each generation's open-source support end in its project API.
function springGenerationClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  if (rule.purl !== "pkg:maven/org.springframework/spring-core" || rule.event !== "end-of-support" || !rule.deadline)
    return;
  const [, major, minor, nextMajor, nextMinor] =
    /^vers:maven\/>=(\d+)\.(\d+)\.0\|<(\d+)\.(\d+)\.0-alpha$/u.exec(rule.vers) ?? [];
  if (major === undefined || nextMajor !== major || Number(nextMinor) !== Number(minor) + 1) return;
  const api = citedCapture(rule, "https://api.spring.io/projects/spring-framework/generations", captures, true);
  if (!api) return;
  let generations: { name?: unknown; ossSupportEndDate?: unknown }[];
  try {
    generations = JSON.parse(api.body)._embedded.generations;
  } catch {
    return;
  }
  const matches = generations.filter(({ name }) => name === `${major}.${minor}.x`);
  const end = matches.length === 1 ? matches[0]!.ossSupportEndDate : undefined;
  if (!isIsoDate(end)) return;
  return {
    location: `${api.url}: ${major}.${minor}.x ossSupportEndDate ${end}`,
    date: end === rule.deadline,
    authoritative: true,
  };
}

function phpSupportClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  if (rule.purl !== "pkg:generic/php" || !rule.deadline) return;
  const branch = minorBranch(rule.vers);
  if (!branch) return;
  const { event } = rule;
  const sources =
    event === "end-of-active-support"
      ? [[phpPolicy, "Active Support Until"]]
      : event === "scheduled-end-of-life"
        ? [[phpPolicy, "Security Support Until"]]
        : event === "end-of-life"
          ? [
              [phpRetired, "Date"],
              [phpPolicy, "Security Support Until"],
            ]
          : [];
  const rows = sources.flatMap(([url, column]) => {
    const observed = citedCapture(rule, url!, captures, true);
    if (!observed || !column) return [];
    const cell = exactTableCell(observed.body, rule.id, "Branch", column, branch);
    return cell?.dates?.length === 1 ? [{ observed, cell, date: cell.dates[0]!.iso }] : [];
  });
  if (!rows.length || new Set(rows.map(({ date }) => date)).size !== 1) return;
  return {
    location: `${rows[0]!.observed.url}: ${rows[0]!.cell.block}`,
    date: rows[0]!.date === rule.deadline,
    authoritative: true,
  };
}

/** Apple states no lifecycle wording, only the minimum an upload must be built with. */
function appleSubmissionClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  const platform = /^pkg:generic\/(ios|ipados|tvos|visionos|watchos)-sdk$/u.exec(rule.purl)?.[1];
  const major = /^vers:semver\/(?:>=\d+\.0\.0\|)?<(\d+)\.0\.0$/u.exec(rule.vers)?.[1];
  const page = citedCapture(rule, APPLE_PAGE_URL, captures);
  if (!platform || !major || !page || rule.event !== "end-of-support") return;
  const notice = parseNotices(page.body).notices.find(({ sdks }) => sdks[platform] === Number(major));
  if (!notice) return;
  return {
    location: `${page.url}#${notice.anchor}`,
    date: notice.date === rule.deadline,
    authoritative: true,
  };
}

export function documentedVendorPhases(
  left: RegistryV2Rule,
  right: RegistryV2Rule,
  captures: ReadonlyMap<string, Capture>,
) {
  if (left.purl === "pkg:generic/debian" && vendorPhasePair(left, right))
    return !!vendorFeedClaim(left, captures) && !!vendorFeedClaim(right, captures);
  // Rails ends bug fixes before security fixes on one range; each rule's date gate checks its own date.
  if (left.purl === "pkg:gem/rails") return vendorPhasePair(left, right);
  if (
    left.purl === right.purl &&
    left.vers === right.vers &&
    left.sources.some(({ url }) => osReleaseUrl(url)) &&
    right.sources.some(({ url }) => osReleaseUrl(url))
  ) {
    const [active, end] = left.event === "end-of-active-support" ? [left, right] : [right, left];
    return (
      active.event === "end-of-active-support" &&
      (end.event === "scheduled-end-of-life" ||
        end.event === "end-of-life" ||
        end.event === "end-of-extended-support") &&
      !!active.deadline &&
      !!end.deadline &&
      active.deadline < end.deadline &&
      !!vendorFeedClaim(active, captures) &&
      !!vendorFeedClaim(end, captures)
    );
  }
  if (left.purl !== "pkg:generic/php" || right.purl !== left.purl || right.vers !== left.vers) return false;
  const [active, security] = left.event === "end-of-active-support" ? [left, right] : [right, left];
  return (
    active.event === "end-of-active-support" &&
    (security.event === "scheduled-end-of-life" || security.event === "end-of-life") &&
    !!active.deadline &&
    !!security.deadline &&
    active.deadline < security.deadline &&
    phpSupportClaim(active, captures)?.date === true &&
    phpSupportClaim(security, captures)?.date === true
  );
}

export function documentedVendorSuccessor(
  rule: RegistryV2Rule,
  purl: string,
  range: string | undefined,
  today: string,
  captures: ReadonlyMap<string, Capture>,
) {
  if (rule.purl === cpython && purl === cpython && range) return supportedPythonLine(rule, range, today, captures);
  if (webApiClaim(rule, captures) || libraryApiClaim(rule, captures))
    return rule.replacements?.some((target) => target.purl === purl && target.vers === range) ?? false;
  if (nodeDeprecationClaim(rule, captures)) return nodeDeprecationNames(rule, purl, captures);
  if (extensionClaim(rule, captures))
    return rule.replacements?.some((target) => target.purl === purl && target.vers === range) ?? false;
  if (rule.event === "removed" && purl.startsWith("pkg:generic/kubernetes/") && range) {
    const guide = citedCapture(rule, KUBERNETES_DEPRECATION_GUIDE_URL, captures);
    const match = guide && kubernetesApiRemoval(rule, guide);
    const recommendation = /^([a-z0-9][a-z0-9.-]*)\/(v\d+) ([A-Z][A-Za-z0-9]*)(?:, available since v1\.\d+)?$/u.exec(
      match?.removal.replacement ?? "",
    );
    if (match && recommendation) {
      const [, group, version, kind] = recommendation;
      const target = `pkg:generic/kubernetes/${group}/${kind}`;
      const exact = `vers:semver/${kubernetesRuleVersion(version!)}`;
      return (
        purl === target &&
        range === exact &&
        !match.removals.some((entry) => entry.purl === target && entry.vers === exact)
      );
    }
  }
  if (rule.purl.startsWith(lambdaPrefix) && purl.startsWith(lambdaPrefix) && purl !== rule.purl) {
    const inventory = citedCapture(rule, lambdaRuntimes, captures);
    const date = inventory && lambdaDate(inventory.body, rule.id, purl.slice(lambdaPrefix.length));
    return !!date && date >= today && (!range || parseVers(range).all);
  }
  for (const [prefix, url, dateHeader] of googleRuntimeSchedules) {
    if (!rule.purl.startsWith(prefix) || !purl.startsWith(prefix) || purl === rule.purl) continue;
    if (range && !parseVers(range).all) return false;
    const inventory = citedCapture(rule, url, captures);
    if (!inventory) return false;
    const result = exactTableCell(inventory.body, rule.id, "Runtime ID", dateHeader, purl.slice(prefix.length));
    if (result?.dates?.length === 1) return !!result.dates[0] && result.dates[0].iso >= today;
    // A vendor's approximate month in a strictly later year proves current support, without assigning a day.
    const estimate = /: [A-Z][a-z]+(?:\/[A-Z][a-z]+)? (\d{4})$/u.exec(result?.block ?? "");
    return !!estimate && estimate[1]! > today.slice(0, 4);
  }
  if (
    rule.provenance.importer?.startsWith("platform-") &&
    rule.replacements?.some((target) => target.purl === purl && target.vers === range)
  )
    return !!vendorFeedClaim(rule, captures);
  if (serverVendorSuccessor(rule, purl, range, captures)) return true;
  if (purl !== rule.purl || !range) return false;
  if (vendorDistroSuccessor(rule, range, today, captures)) return true;
  if (purl === "pkg:github/ruby/ruby") {
    const inventory = citedCapture(rule, rubyBranches, captures);
    const branch = range.startsWith("vers:gem/") && minorBranch(range.replace("vers:gem/", "vers:semver/"));
    if (!inventory || !branch || versContains(rule.vers, `${branch}.0`)) return false;
    const entries = [
      ...pageText(inventory.body).matchAll(
        /\bRuby (\d+\.\d+) status: ([a-z ]{1,40}) release date: (\d{4}-\d{2}-\d{2})\b/gu,
      ),
    ].filter((entry) => entry[1] === branch);
    const release = entries[0]?.[3];
    return entries.length === 1 && entries[0]?.[2] === "normal maintenance" && isIsoDate(release) && release <= today;
  }
  if (purl === "pkg:generic/sles") {
    const inventory = citedCapture(rule, susePolicy, captures);
    const branch = minorBranch(range);
    if (!inventory || !branch || !branch.startsWith("16.") || versContains(rule.vers, `${branch}.0`)) return false;
    const label = `SUSE Linux Enterprise Server ${branch}`;
    const start = exactTableCell(inventory.body, rule.id, "Releases", "FCS Date", label)?.dates;
    const end = exactTableCell(inventory.body, rule.id, "Releases", "General Ends", label)?.dates;
    return start?.length === 1 && end?.length === 1 && start[0]!.iso <= today && today <= end[0]!.iso;
  }
  if (purl === "pkg:generic/php") {
    const inventory = citedCapture(rule, phpPolicy, captures);
    const branch = minorBranch(range);
    if (!inventory || !branch || minorBranch(rule.vers) === branch) return false;
    const result = exactTableCell(inventory.body, rule.id, "Branch", "Security Support Until", branch);
    return result?.dates?.length === 1 && !!result.dates[0] && result.dates[0].iso >= today;
  }
  if (purl === "pkg:generic/postgresql") {
    const inventory = citedCapture(rule, postgresPolicy, captures);
    const major = postgresMajor(range);
    if (!inventory || !major || postgresMajor(rule.vers) === major) return false;
    return (
      exactTableCell(inventory.body, rule.id, "Version", "Supported", major)?.block === `${major} | Supported: Yes`
    );
  }
  if (purl === "pkg:generic/alpine" || purl === "pkg:github/redis/redis") {
    const alpine = purl === "pkg:generic/alpine";
    const inventory = citedCapture(rule, alpine ? alpinePolicy : redisPolicy, captures);
    const branch = minorBranch(range);
    if (!inventory || !branch || versContains(rule.vers, `${branch}.0`)) return false;
    const level = alpine
      ? exactTableCell(inventory.body, rule.id, "Branch", "Support level", `v${branch}`)?.block
      : exactTableCell(inventory.body, rule.id, "Version", "Status", `Redis ${branch}`)?.block;
    if (alpine ? !/ \| Support level: main(?: and community)?$/u.test(level ?? "") : !level?.endsWith(" | Status: GA"))
      return false;
    const result = alpine
      ? exactTableCell(inventory.body, rule.id, "Branch", "End of support", `v${branch}`)
      : exactTableCell(inventory.body, rule.id, "Version", "EOL Date", `Redis ${branch}`);
    return result?.dates?.length === 1 && !!result.dates[0] && result.dates[0].iso > today;
  }
  if (purl === "pkg:generic/dotnet") {
    const index = citedCapture(rule, dotnetIndex, captures);
    const major = /^vers:semver\/>=(\d+)\.0\.0\|<(\d+)\.0\.0$/u.exec(range);
    if (!index || !major || Number(major[2]) !== Number(major[1]) + 1) return false;
    const release = dotnetChannel(index, `${major[1]}.0`);
    const runtime = release?.["latest-runtime"];
    return (
      release?.["support-phase"] === "active" &&
      isIsoDate(release["latest-release-date"]) &&
      release["latest-release-date"] <= today &&
      isIsoDate(release["eol-date"]) &&
      release["eol-date"] > today &&
      typeof runtime === "string" &&
      /^\d+\.\d+\.\d+$/u.test(runtime) &&
      versContains(range, runtime) &&
      !versContains(rule.vers, runtime)
    );
  }
  if (purl === "pkg:github/nodejs/node") {
    const schedule = citedCapture(rule, nodeSchedule, captures);
    const major = /^vers:semver\/>=(\d+)\.0\.0\|<(\d+)\.0\.0$/u.exec(range);
    if (!schedule || !major || Number(major[2]) !== Number(major[1]) + 1) return false;
    try {
      const release = JSON.parse(schedule.body)[`v${major[1]}`];
      return (
        isIsoDate(release?.lts) &&
        release.lts <= today &&
        isIsoDate(release.end) &&
        release.end >= today &&
        !versContains(rule.vers, `${major[1]}.0.0`)
      );
    } catch {
      return false;
    }
  }
  if (purl === pipelineImage) {
    const inventory = citedCapture(rule, pipelineInventory, captures);
    const exact = /^vers:intdot\/(\d+)$/u.exec(range);
    if (!inventory || !exact || versContains(rule.vers, exact[1]!)) return false;
    const row = new RegExp(`^macOS ${exact[1]} [A-Z]\\w* macOS-${exact[1]} macOS-${exact[1]} Link$`, "u");
    return [...inventory.body.matchAll(/<tr\b[^>]*>([^]*?)<\/tr\s*>/giu)].some((match) =>
      row.test(pageText(match[1]!)),
    );
  }
  if (purl === appService) {
    const index = citedCapture(rule, dotnetIndex, captures);
    const quickstart = citedCapture(rule, appQuickstart, captures);
    if (!index || !quickstart || !/^vers:semver\/>=\d+\.\d+\.\d+\|<\d+\.\d+\.\d+$/u.test(range)) return false;
    const versions = [
      ...new Set([...pageText(quickstart.body).matchAll(/\bDOTNETCORE[:|](\d+\.\d+)\b/gu)].map((match) => match[1]!)),
    ];
    return versions.some((version) => {
      const release = dotnetChannel(index, version);
      return (
        release?.["support-phase"] === "active" &&
        isIsoDate(release["eol-date"]) &&
        release["eol-date"] > today &&
        typeof release["latest-runtime"] === "string" &&
        /^\d+\.\d+\.\d+$/u.test(release["latest-runtime"]) &&
        versContains(range, release["latest-runtime"]) &&
        !versContains(rule.vers, release["latest-runtime"])
      );
    });
  }
  return false;
}

const wagtailSchedule = "https://github.com/wagtail/wagtail/wiki/Release-schedule";

// The schedule's "Security support" column is the end of support, but its cells carry no lifecycle wording.
function wagtailSupportClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  if (rule.purl !== "pkg:pypi/wagtail" || rule.event !== "end-of-support" || !rule.deadline) return;
  const [, major, minor, nextMajor, nextMinor] = /^vers:pypi\/>=(\d+)\.(\d+)\|<(\d+)\.(\d+)$/u.exec(rule.vers) ?? [];
  const page = citedCapture(rule, wagtailSchedule, captures, true);
  if (!page || nextMajor !== major || Number(nextMinor) !== Number(minor) + 1 || rule.deadline > page.at) return;
  const line = `${major}.${minor}`;
  const cell = [line, `${line} LTS`]
    .map((label) => exactTableCell(page.body, rule.id, "Version", "Security support", label))
    .find(Boolean);
  const end = cell?.dates?.length === 1 ? cell.dates[0]! : undefined;
  if (!cell || !end) return;
  return {
    location: `${page.url}: ${cell.block}`,
    date:
      end.precision === "month"
        ? end.iso === rule.endOfLifeMonth && rule.deadline === lastDayOfMonth(end.iso)
        : end.iso === rule.deadline,
    authoritative: true,
  };
}

const celeryPolicy = /^https:\/\/raw\.githubusercontent\.com\/celery\/celery\/[a-f0-9]{40}\/SECURITY\.md$/u;

// Celery marks unsupported lines with a cross in its security table and states no date.
function celerySupportClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  if (rule.purl !== "pkg:pypi/celery" || rule.event !== "end-of-support" || rule.deadline) return;
  const source = rule.sources.find(({ url }) => celeryPolicy.test(url));
  const page = source && captures.get(source.archiveUrl ?? source.url);
  if (!page) return;
  const line = /^vers:pypi\/>=(\d+)\.(\d+)\|<(\d+)\.(\d+)$/u.exec(rule.vers);
  const label =
    line && line[1] === line[3] && Number(line[4]) === Number(line[2]) + 1
      ? `${line[1]}.${line[2]}.x`
      : rule.vers.replace(/^vers:pypi\/<(\d+\.\d+)$/u, "< $1");
  const row = supportTable(page.body).rows.find((entry) => entry.label === label && !entry.supported);
  return row && { location: `${page.url}: ${row.label} is not supported`, date: false, authoritative: true };
}

// Replays a rolling support policy from the recorded policy page and npm publication times.
function rollingSupportClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  const policy = rollingPolicyOf(rule);
  const source = policy && rule.sources.find(({ url }) => url === policy.source.url);
  if (!policy || !source) return;
  const page = captures.get(source.archiveUrl ?? source.url);
  const releases = captures.get(releasesUrl(policy));
  if (!page || !releases) return;
  const derived = policyRules(policy, page.body, releases.body, releases.at).find(
    ({ vers, event }) => vers === rule.vers && event === rule.event,
  );
  return (
    derived && {
      location: `${page.url} and ${releases.url}`,
      date: derived.deadline === rule.deadline,
      authoritative: true,
    }
  );
}

type VendorClaim =
  | { location: string; date: boolean; authoritative: boolean; reason?: never }
  | { reason: string; location?: never; date?: never; authoritative?: never };

/** A GHC status row marked "Not recommended for use" with no next release. */
function ghcStatusClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  if (rule.purl !== "pkg:generic/ghc" || rule.event !== "deprecated" || rule.deadline) return;
  const branch = minorBranch(rule.vers);
  const observed = citedCapture(rule, "https://gitlab.haskell.org/ghc/ghc/-/wikis/GHC-Status", captures, true);
  if (!branch || !observed) return;
  // The row survives both as markdown and as the escaped markdown inside the wiki page.
  const row = new RegExp(
    `\\|\\s*${branch.replace(".", "\\\\*\\.")} \\([^|]*\\|[^|]*\\|[^|]*\\|\\s*None\\s*\\|\\s*:red_square:\\s*Not recommended for use\\s*\\|`,
    "u",
  ).exec(observed.body)?.[0];
  return row ? { location: `${observed.url}: ${row}`, date: false, authoritative: true } : undefined;
}

/** The WordPress.org statement that only the last major release is supported. */
function wordpressSupportClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  if (rule.purl !== "pkg:github/wordpress/wordpress-develop" || rule.event !== "end-of-support" || rule.deadline)
    return;
  const observed = citedCapture(
    rule,
    "https://wordpress.org/documentation/article/supported-versions/",
    captures,
    true,
  );
  const text = observed?.body
    .replace(/<[^>]+>/gu, " ")
    .replace(/&nbsp;/gu, " ")
    .replace(/\s+/gu, " ");
  const sentence = text?.match(
    /only current officially supported version is the last major release of WordPress/u,
  )?.[0];
  // The range ends below the release that was last when the page was read.
  if (!observed || !sentence || rule.vers !== "vers:semver/>=4.7.0|<7.2.0-0") return;
  return { location: `${observed.url}: ${sentence}`, date: false, authoritative: true };
}

export function vendorClaim(
  rule: RegistryV2Rule,
  locators: Locators,
  captures: ReadonlyMap<string, Capture>,
): VendorClaim {
  const typed =
    actionClaim(rule, captures) ??
    runnerClaim(rule, captures) ??
    extensionClaim(rule, captures) ??
    webApiClaim(rule, captures) ??
    libraryApiClaim(rule, captures) ??
    runtimeApiClaim(rule, captures) ??
    nodeDeprecationClaim(rule, captures) ??
    kubernetesApiClaim(rule, captures) ??
    kubernetesFeatureGateClaim(rule, captures) ??
    angularSupportClaim(rule, captures) ??
    appServiceSupportClaim(rule, captures) ??
    dotnetSupportClaim(rule, captures) ??
    entityFrameworkSupportClaim(rule, captures) ??
    efCoreSupportClaim(rule, captures) ??
    springGenerationClaim(rule, captures) ??
    lambdaSupportClaim(rule, captures) ??
    googleFunctionsClaim(rule, captures) ??
    postgresSupportClaim(rule, captures) ??
    phpSupportClaim(rule, captures) ??
    ghcStatusClaim(rule, captures) ??
    wordpressSupportClaim(rule, captures) ??
    appleSubmissionClaim(rule, captures) ??
    wagtailSupportClaim(rule, captures) ??
    celerySupportClaim(rule, captures) ??
    rollingSupportClaim(rule, captures) ??
    vendorFeedClaim(rule, captures);
  if (typed) return typed;
  const found: { target: Target; block: string; date: boolean; url: string; official: boolean }[] = [];
  for (const { url, archiveUrl } of rule.sources) {
    const capture = captures.get(archiveUrl ?? url);
    if (!capture) continue;
    for (const locator of locators[archiveUrl ?? ""] ?? locators[url] ?? []) {
      const targets = locator.targets.filter(({ ruleId }) => ruleId === rule.id);
      if (!targets.length) continue;
      // Each schedule maps a release line straight to its end day or month.
      const schedule =
        locator.kind === "json-pointer" &&
        ((url === "https://raw.githubusercontent.com/nodejs/Release/main/schedule.json" &&
          locator.pointer === "/{line}/end") ||
          (url === "https://peps.python.org/api/release-cycle.json" && locator.pointer === "/{line}/end_of_life"));
      if (locator.kind === "json-pointer" && !schedule) continue;
      const policy =
        locator.kind === "text-near" && locator.policySource ? captures.get(locator.policySource)?.body : undefined;
      for (const match of locate(capture.body, { ...locator, targets }, policy)) {
        if (!("block" in match)) continue;
        const block =
          schedule && match.dates?.length === 1
            ? `${match.target.line} | End of life: ${match.dates[0]!.iso}`
            : match.block;
        if (!block) continue;
        // The Rails security policy writes "end-of-life".
        const prose = rule.purl === "pkg:gem/rails" ? block.replaceAll("end-of-life", "end of life") : block;
        if (!wording[rule.event].test(prose)) continue;
        const deadline = match.target.releaseLine
          ? rule.releaseLineDeadlines?.[match.target.releaseLine]
          : rule.deadline;
        const written = match.dates?.length === 1 ? match.dates[0]! : undefined;
        // A vendor month supports only the last day of the month the rule itself records.
        const date =
          isIsoDate(deadline) &&
          (written?.iso === deadline ||
            (!match.target.releaseLine &&
              written?.precision === "month" &&
              written.iso === rule.endOfLifeMonth &&
              deadline === lastDayOfMonth(written.iso)));
        found.push({
          target: match.target,
          block,
          date,
          url: capture.url,
          official: officialDocument(url) !== undefined,
        });
      }
    }
  }
  const datedLines = Object.keys(rule.releaseLineDeadlines ?? {});
  const targets = [...new Map(found.map(({ target }) => [target.releaseLine ?? target.line, target])).values()];
  if (!found.length || !describesRange(rule, targets))
    return { reason: "No unambiguous archived vendor block establishes the event and affected range" };
  const dateCovered = (matches: typeof found) =>
    datedLines.length
      ? datedLines.every((line) => matches.some((match) => match.target.releaseLine === line && match.date)) &&
        (!rule.deadline || matches.some((match) => match.target.releaseLine === undefined && match.date))
      : matches.some((match) => match.date);
  const primary = found.filter(({ official }) => official);
  const primaryTargets = [
    ...new Map(primary.map(({ target }) => [target.releaseLine ?? target.line, target])).values(),
  ];
  return {
    location: found.map(({ url, block }) => `${url}: ${block}`).join("\n"),
    date: dateCovered(found),
    authoritative:
      primary.length > 0 &&
      describesRange(rule, primaryTargets) &&
      (!(rule.deadline || datedLines.length) || dateCovered(primary)),
  };
}
