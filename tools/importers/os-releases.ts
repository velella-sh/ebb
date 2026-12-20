import { isIsoDate, type LifecycleEvent } from "../../src/registry.js";
import { evidenceDates } from "../sources/source-date.js";
import { pageText } from "../vendor-drift/content.js";
import { locate, tableLabels } from "../vendor-drift/extract.js";
import { noSuccessor } from "./registry-text.js";
import type { DraftRule } from "./types.js";

const bodhi = "https://bodhi.fedoraproject.org/releases/F";
const lifecycle = "https://learn.microsoft.com/en-us/lifecycle/products/";
export const osReleaseSources = {
  rocky: "https://docs.rockylinux.org/releases/",
  alma: "https://wiki.almalinux.org/release-notes/",
  oracle: "https://www.oracle.com/a/ocom/docs/elsp-lifetime-069338.pdf",
  leap: "https://calendar.opensuse.org/teams/product-schedule/events/leap-15-6-eol",
  freebsd: "https://www.freebsd.org/security/",
  freebsdUnsupported: "https://www.freebsd.org/security/unsupported/",
  windows11: "https://learn.microsoft.com/en-us/windows/release-health/windows11-release-information",
  windows10: "https://learn.microsoft.com/en-us/windows/release-health/release-information",
  windows10Home: `${lifecycle}windows-10-home-and-pro`,
  windows10Enterprise: `${lifecycle}windows-10-enterprise-and-education`,
  windows11Home: `${lifecycle}windows-11-home-and-pro`,
  windows11Enterprise: `${lifecycle}windows-11-enterprise-and-education`,
};

export function osReleaseUrl(url: string) {
  return (
    Object.values(osReleaseSources).includes(url) ||
    /^https:\/\/learn\.microsoft\.com\/en-us\/lifecycle\/products\/windows-server-20\d\d$/u.test(url) ||
    /^https:\/\/bodhi\.fedoraproject\.org\/releases\/F\d+$/u.test(url)
  );
}

const calendarEvent = "end-of-life";
const activeEvent = "end-of-active-support";
const extendedEvent = "end-of-extended-support";

type Source = DraftRule["sources"][number];

function interval(line: string, scheme = "semver") {
  const next = line.split(".").map(Number);
  next[next.length - 1]!++;
  const full = (value: string) => (scheme === "semver" ? [...value.split("."), "0", "0"].slice(0, 3).join(".") : value);
  return `vers:${scheme}/>=${full(line)}|<${full(next.join("."))}`;
}

function rule(
  key: string,
  name: string,
  line: string,
  phase: string,
  phaseEvent: LifecycleEvent,
  date: string,
  today: string,
  sources: Source[],
  vers = interval(line),
): DraftRule | undefined {
  const month = /^\d{4}-\d{2}$/u.test(date) ? date : undefined;
  const deadline = month
    ? new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10)
    : date;
  if (!isIsoDate(deadline)) return;
  const scheduled = phaseEvent === calendarEvent && deadline >= today;
  return {
    id: `container.host-${key}.${phaseEvent}-${line.toLowerCase()}`,
    ecosystem: "container",
    purl: `pkg:generic/${key}`,
    vers,
    event: scheduled ? "scheduled-end-of-life" : phaseEvent,
    title: `${name} ${line} ${phase}`,
    summary: `${sources[0]!.title} gives ${date} as the ${phase} date for ${name} ${line}.`,
    severity: phaseEvent === calendarEvent && !scheduled ? "high" : "low",
    deadline,
    ...(month && { endOfLifeMonth: month }),
    ...(sources.length === 1 && {
      singleSource: { reason: "sole-publisher", note: "The cited publisher maintains the official release schedule." },
    }),
    noSuccessor: noSuccessor(sources[0]!.url),
    sources,
  };
}

function tableDate(body: string, lineHeader: string, dateHeader: string, line: string, us = false) {
  const [match] = locate(body, {
    kind: "html-table",
    lineHeader,
    dateHeader,
    targets: [{ ruleId: line, line }],
  });
  if (!match || !("block" in match)) return;
  if (us) {
    // Microsoft Lifecycle exposes a UTC timestamp and localizes it to Pacific Time in the browser.
    const value = /: (\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}:\d{2}:\d{2}) (AM|PM)$/u.exec(match.block);
    if (!value) return;
    const utc = new Date(`${value[1]}/${value[2]}/${value[3]} ${value[4]} ${value[5]} UTC`);
    if (Number.isNaN(utc.valueOf())) return;
    return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Los_Angeles" }).format(utc);
  }
  return match.dates?.length === 1 ? match.dates[0]!.iso : undefined;
}

const source = (title: string, url: string): Source => ({ title, url });
const { rocky, alma, oracle, leap, freebsd, freebsdUnsupported, windows11, windows10 } = osReleaseSources;

/** Draft only claims whose date and version scope can both be recovered from the publisher's response. */
export function osReleaseDrafts(url: string, body: string, today: string, read: (url: string) => string | undefined) {
  const drafts: DraftRule[] = [];
  const add = (...args: Parameters<typeof rule>) => {
    const draft = rule(...args);
    if (draft) drafts.push(draft);
  };
  if (url.startsWith(bodhi)) {
    const { name, version, state, eol } = JSON.parse(body);
    if (
      /^\d+$/u.test(version) &&
      name === `F${version}` &&
      url === `${bodhi}${version}` &&
      (state === "current" || state === "archived") &&
      isIsoDate(eol)
    ) {
      add("fedora", "Fedora Linux", version, "end of life", calendarEvent, eol, today, [
        source("Fedora Bodhi release record", url),
      ]);
    }
  } else if (url === rocky) {
    for (const label of tableLabels(body, "Release", "End of Life")) {
      const line = /^Rocky Linux (\d+)$/u.exec(label)?.[1];
      if (!line) continue;
      const sources = [source("Rocky Linux releases", url)];
      const active = tableDate(body, "Release", "Active Support Ends", label);
      const end = tableDate(body, "Release", "End of Life", label);
      if (active) add("rocky-linux", "Rocky Linux", line, "end of active support", activeEvent, active, today, sources);
      if (end) add("rocky-linux", "Rocky Linux", line, "end of life", calendarEvent, end, today, sources);
    }
  } else if (url === alma) {
    for (const [, line, paragraph] of pageText(body).matchAll(
      /AlmaLinux OS (\d+) Version \1 will have (active support until [^.]+)\./gu,
    )) {
      const parts = /^active support until (.+), and security support until (.+)$/u.exec(paragraph!);
      if (!parts) continue;
      const sources = [source("AlmaLinux OS release notes", url)];
      const active = evidenceDates(parts[1]!)[0]?.iso;
      const end = evidenceDates(parts[2]!)[0]?.iso;
      if (active) add("almalinux", "AlmaLinux OS", line!, "end of active support", activeEvent, active, today, sources);
      if (end) add("almalinux", "AlmaLinux OS", line!, "end of security support", calendarEvent, end, today, sources);
    }
  } else if (url === oracle) {
    for (const match of body.matchAll(
      /^Oracle Linux (\d+)\*?\s+([A-Za-z]+ \d{4})\s+([A-Za-z]+ \d{4})\s+(?:[A-Za-z]+ \d{4}|Not Available)\s+Indefinite$/gmu,
    )) {
      const [, line, , premier] = match;
      const date = evidenceDates(premier!)[0]?.iso;
      if (date)
        add("oracle-linux", "Oracle Linux", line!, "end of Premier Support", activeEvent, date, today, [
          source("Oracle Lifetime Support Policy", url),
        ]);
    }
  } else if (url === leap) {
    const date = /Leap 15\.6: End of Life[^]*?Run by the Product Schedule\s+([A-Z][a-z]+ \d{1,2}, \d{4})/iu.exec(
      pageText(body),
    )?.[1];
    const day = date && evidenceDates(date)[0]?.iso;
    if (day)
      add("opensuse-leap", "openSUSE Leap", "15.6", "end of life", calendarEvent, day, today, [
        source("openSUSE Product Schedule: Leap 15.6 EOL", url),
      ]);
  } else if (url === freebsd || url === freebsdUnsupported) {
    const column = url === freebsd ? "Expected EoL" : "EoL";
    for (const label of tableLabels(body, "Branch", column)) {
      const line = /^releng\/(\d+\.\d+)$/u.exec(label)?.[1];
      if (!line || Number(line.split(".")[0]) < 13) continue;
      const day = tableDate(body, "Branch", column, label);
      if (day)
        add(
          "freebsd",
          "FreeBSD RELEASE",
          line,
          "end of life",
          calendarEvent,
          day,
          today,
          [source("FreeBSD Security Information", url)],
          `vers:semver/${line}.0-RELEASE|${line}.0`,
        );
    }
  } else if (url.startsWith(`${lifecycle}windows-server-`)) {
    const line = /windows-server-(20\d\d)$/u.exec(url)?.[1];
    if (!line) return drafts;
    const label = `Windows Server ${line}`;
    const sources = [source(`${label} lifecycle`, url)];
    const active = tableDate(body, "Listing", "Mainstream End Date", label, true);
    const extended = tableDate(body, "Listing", "Extended End Date", label, true);
    if (active)
      add(
        "windows-server",
        "Windows Server",
        line,
        "end of Mainstream Support",
        activeEvent,
        active,
        today,
        sources,
        `vers:intdot/${line}`,
      );
    if (extended)
      add(
        "windows-server",
        "Windows Server",
        line,
        "end of Extended Support",
        extendedEvent,
        extended,
        today,
        sources,
        `vers:intdot/${line}`,
      );
  } else if (url.startsWith(`${lifecycle}windows-`)) {
    const edition = /^windows-(10|11)-(home-and-pro|enterprise-and-education)$/u.exec(url.slice(lifecycle.length));
    if (!edition) return drafts;
    const [, major, slug] = edition;
    const infoUrl = major === "11" ? windows11 : windows10;
    const inventory = read(infoUrl);
    if (!inventory) return drafts;
    const suffix = slug === "home-and-pro" ? "home-pro" : "enterprise-education";
    const label = `Windows ${major} ${suffix === "home-pro" ? "Home and Pro" : "Enterprise and Education"}`;
    for (const line of tableLabels(body, "Version", "End Date")) {
      const feature = /^Version (\d{2}H[12])$/u.exec(line)?.[1];
      if (!feature) continue;
      const [row] = locate(inventory, {
        kind: "html-table",
        lineHeader: "Version",
        dateHeader: "Latest build",
        targets: [{ ruleId: feature, line: feature }],
      });
      // A raw build only identifies the feature release within the caller's edition-specific PURL.
      const build = row && "block" in row ? /Latest build: (\d+)\.\d+$/u.exec(row.block)?.[1] : undefined;
      const day = tableDate(body, "Version", "End Date", line, true);
      const audience =
        suffix === "home-pro"
          ? "Home, Pro, Pro Education, and Pro for Workstations"
          : "Enterprise, Education, IoT Enterprise, and Enterprise multi-session";
      const corroboratingDate = tableDate(inventory, "Version", `End of updates: ${audience}`, feature);
      if (build && day && (!corroboratingDate || corroboratingDate === day))
        add(
          `windows-${major}-${suffix}`,
          label,
          feature,
          "end of updates",
          calendarEvent,
          day,
          today,
          [source(`${label} lifecycle`, url), source(`Windows ${major} release information`, infoUrl)],
          interval(`10.0.${build}`, "intdot"),
        );
    }
  }
  return drafts;
}
