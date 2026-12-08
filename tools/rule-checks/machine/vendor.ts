import { parsePurl } from "../../../src/purl.js";
import { isIsoDate, type LifecycleEvent, type RegistryV2Rule } from "../../../src/registry.js";
import { parseVers, versionScheme } from "../../../src/vers.js";
import { locate } from "../../vendor-drift/extract.js";
import type { Locators, Target } from "../../vendor-drift/locator.js";
import { officialDocument } from "../../source-independence.js";
import type { Capture } from "./claim.js";

const wording: Record<LifecycleEvent, RegExp> = {
  deprecated: /\bdeprecat(?:ed|ion)\b/i,
  "end-of-support": /\b(?:end of (?:standard )?support|no longer supported|support ended)\b/i,
  "end-of-life": /\b(?:end of life|eol|unsupported|final release)\b/i,
  removed: /\b(?:removed|removal)\b/i,
  "scheduled-end-of-life": /\b(?:end of (?:life|(?:standard )?support)|eol|deprecation date|support ends)\b/i,
  "end-of-active-support": /\b(?:active support|full support|bugfix)\b/i,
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
    return (
      range.constraints.length === merged.length * 2 &&
      range.constraints.every(({ comparator, version }, index) => {
        const boundary = merged[Math.floor(index / 2)]!;
        return index % 2 === 0
          ? comparator === ">=" && compare(version, boundary.from) === 0
          : comparator === "<" && compare(version, boundary.to) === 0;
      })
    );
  } catch {
    return false;
  }
}

export function vendorClaim(rule: RegistryV2Rule, locators: Locators, captures: ReadonlyMap<string, Capture>) {
  const found: { target: Target; block: string; date: boolean; url: string; official: boolean }[] = [];
  for (const { url, archiveUrl } of rule.sources) {
    const capture = captures.get(archiveUrl ?? url);
    if (!capture) continue;
    for (const locator of locators[archiveUrl ?? ""] ?? locators[url] ?? []) {
      const targets = locator.targets.filter(({ ruleId }) => ruleId === rule.id);
      if (!targets.length) continue;
      const nodeSchedule =
        url === "https://raw.githubusercontent.com/nodejs/Release/main/schedule.json" &&
        locator.kind === "json-pointer" &&
        locator.pointer === "/{line}/end";
      if (locator.kind === "json-pointer" && !nodeSchedule) continue;
      const policy =
        locator.kind === "text-near" && locator.policySource ? captures.get(locator.policySource)?.body : undefined;
      for (const match of locate(capture.body, { ...locator, targets }, policy)) {
        if (!("block" in match)) continue;
        const block =
          nodeSchedule && match.dates?.length === 1
            ? `${match.target.line} | End of life: ${match.dates[0]!.iso}`
            : match.block;
        if (!block || !wording[rule.event].test(block)) continue;
        const deadline = match.target.releaseLine
          ? rule["x-release-line-deadlines"]?.[match.target.releaseLine]
          : rule.deadline;
        const date = isIsoDate(deadline) && match.dates?.length === 1 && match.dates[0]?.iso === deadline;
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
  const datedLines = Object.keys(rule["x-release-line-deadlines"] ?? {});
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
