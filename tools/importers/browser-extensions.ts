import { isDeepStrictEqual } from "node:util";
import type { RegistryV2Rule } from "../../src/registry.js";

const google = "https://developer.chrome.com/docs/extensions/";
const microsoft =
  "https://raw.githubusercontent.com/MicrosoftDocs/edge-developer/4f89c2e31cbbc2dc0c0ea0e6efc4b77fbc331eef/microsoft-edge/extensions/developer-guide/";
export const extensionSources = {
  chrome: google + "develop/migrate/mv2-deprecation-timeline.md",
  release: "https://developer.chrome.com/release-notes/139.md",
  availability: google + "mv2/reference/browserAction.md",
  migration: google + "develop/migrate/api-calls.md",
  edge: microsoft + "manifest-v3.md",
  apis: microsoft + "api-support.md",
  firefox:
    "https://raw.githubusercontent.com/mdn/content/1423d75af3a0c074689bcc2fc39b48650f7ae7c4/files/en-us/mozilla/add-ons/webextensions/api/extension/geturl/index.md",
};
type Key = keyof typeof extensionSources;
type Responses = ReadonlyMap<string, { body: string }>;
const prefix = "pkg:generic/browser-extension/";

// Each branch requires the vendor's scope and migration wording together.
// A changed notice needs review before it can generate another verdict.
export function extensionDrafts(responses: Responses) {
  const read = (key: Key) => responses.get(extensionSources[key])?.body.replace(/\s+/gu, " ") ?? "";
  const drafts: { keys: Key[]; claim: Partial<RegistryV2Rule> }[] = [];
  function manifest(browser: string, keys: Key[], details: Partial<RegistryV2Rule>) {
    const purl = prefix + browser + "/manifest";
    drafts.push({
      keys,
      claim: {
        id: "browser-extension." + browser + ".manifest-v2",
        purl,
        vers: "vers:intdot/2",
        replacement: "Manifest V3",
        replacements: [{ purl, name: "Manifest V3", kind: "upgrade", vers: "vers:intdot/3" }],
        ...details,
      },
    });
  }
  if (
    read("chrome").includes(
      "Manifest V2 extensions will cease to function for any user upgrading to Chrome 139 and subsequent versions.",
    ) &&
    read("chrome").includes("Manifest V3 alternatives") &&
    read("release").startsWith("# Chrome 139 **Stable release date:** August 5th, 2025 ")
  ) {
    manifest("chrome", ["chrome", "release"], {
      event: "removed",
      deadline: "2025-08-05",
      title: "Chrome 139 removed Manifest V2 support",
      summary:
        "Chrome 139 and later cannot run Manifest V2 extensions, including enterprise installations. The date marks the Chrome 139 stable release.",
    });
  }
  if (
    read("edge").includes(
      "| Nov. 2026 | Users can no longer re-enable Manifest Version 2 extensions in Microsoft Edge. Consumer support for Manifest Version 2 is fully retired. |",
    ) &&
    read("edge").includes("migrate to Manifest V3 now")
  ) {
    manifest("edge-consumer", ["edge"], {
      event: "end-of-support",
      endOfLifeMonth: "2026-11",
      deadline: "2026-11-30",
      title: "Microsoft Edge ended consumer support for Manifest V2",
      summary:
        "Microsoft lists November 2026 for the end of consumer support in Edge. Enterprise deployments follow a separate timeline.",
    });
  }
  function api(browser: string, keys: Key[], symbol: string, replacement: string, details: Partial<RegistryV2Rule>) {
    const base = prefix + browser + "/symbol/";
    drafts.push({
      keys,
      claim: {
        id: "browser-extension." + browser + "." + symbol.split(".").slice(1).join("-").toLowerCase(),
        purl: base + symbol,
        replacement,
        replacements: [{ purl: base + replacement, name: replacement, kind: "successor" }],
        usage: (["javascript", "typescript"] as const).map((language) => ({
          kind: "symbol",
          language,
          symbol,
          shape: browser === "firefox" ? "call" : "reference",
          replacement,
        })),
        ...details,
      },
    });
  }
  const migration = read("migration").includes("Replace the browserAction and pageAction APIs with the action API");
  for (const browser of ["chrome", "edge"]) {
    const chrome = browser === "chrome";
    const available = chrome
      ? read("availability").includes("## Availability ≤ MV2 ")
      : /\| \[browserAction\]\([^|]+\|[^|]+\| MV2 \|/.test(read("apis")) &&
        /\| \[action\]\([^|]+\|[^|]+\| MV3 \|/.test(read("apis"));
    if (available && migration) {
      const name = chrome ? "Chrome" : "Microsoft Edge";
      api(browser, [chrome ? "availability" : "apis", "migration"], "chrome.browserAction", "chrome.action", {
        vers: "vers:intdot/3",
        event: "removed",
        title: name + " Manifest V3 drops chrome.browserAction",
        summary:
          name + " restricts chrome.browserAction to Manifest V2. Manifest V3 uses the unified chrome.action API.",
      });
    }
  }
  if (
    read("firefox").includes("browser.extension.getURL(") &&
    read("firefox").includes("This function is deprecated. Please use [`runtime.getURL`]")
  ) {
    api("firefox", ["firefox"], "browser.extension.getURL", "browser.runtime.getURL", {
      vers: "vers:intdot/2|3",
      event: "deprecated",
      title: "Firefox extension.getURL is deprecated",
      summary: "Mozilla marks browser.extension.getURL as deprecated and directs extensions to browser.runtime.getURL.",
    });
  }
  return drafts;
}

export function extensionClaim(rule: RegistryV2Rule, captures: Responses) {
  if (!rule.purl.startsWith(prefix)) return;
  const draft = extensionDrafts(captures).find(({ claim }) => claim.id === rule.id);
  if (!draft || rule.ecosystem !== "infrastructure" || rule.usageScope || rule.releaseLineDeadlines) return;
  const { claim, keys } = draft;
  if (
    !isDeepStrictEqual(
      rule.sources.map((s) => s.url),
      keys.map((key) => extensionSources[key]),
    )
  )
    return;
  if (
    rule.deadline !== claim.deadline ||
    rule.endOfLifeMonth !== claim.endOfLifeMonth ||
    !isDeepStrictEqual(rule.usage, claim.usage)
  )
    return;
  if (!Object.entries(claim).every(([k, v]) => isDeepStrictEqual(rule[k as keyof RegistryV2Rule], v))) return;
  return { location: rule.sources.map((s) => s.url).join(" and "), date: !!claim.deadline, authoritative: true };
}
