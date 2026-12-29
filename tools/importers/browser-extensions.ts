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
  // developer.chrome.com refuses automated reads of this page, so Ebb reads Google's own source for it.
  serviceWorker:
    "https://raw.githubusercontent.com/GoogleChrome/developer.chrome.com/c3430fa52f4a9140873be6313e06ae27786059fd/site/en/docs/extensions/migrating/to-service-workers/index.md",
  edge: microsoft + "manifest-v3.md",
  apis: microsoft + "api-support.md",
  firefox:
    "https://raw.githubusercontent.com/mdn/content/1423d75af3a0c074689bcc2fc39b48650f7ae7c4/files/en-us/mozilla/add-ons/webextensions/api/extension/geturl/index.md",
  firefoxAction:
    "https://raw.githubusercontent.com/mdn/content/ad10f9545044bd5f60fdd6530acc6a4e106df6b2/files/en-us/mozilla/add-ons/webextensions/manifest.json/browser_action/index.md",
  firefoxStyles:
    "https://raw.githubusercontent.com/mdn/content/ad10f9545044bd5f60fdd6530acc6a4e106df6b2/files/en-us/mozilla/add-ons/webextensions/user_interface/browser_styles/index.md",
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
  function key(browser: string, keys: Key[], name: string, details: Partial<RegistryV2Rule>) {
    const base = prefix + browser + "/manifest-key/";
    drafts.push({
      keys,
      claim: {
        id: "browser-extension." + browser + ".manifest-key." + name.replaceAll(/[._]/g, "-"),
        purl: base + name,
        vers: "vers:intdot/3",
        ...details,
      },
    });
  }
  const action = (browser: string) => ({
    replacement: "action",
    replacements: [{ purl: prefix + browser + "/manifest-key/action", name: "action", kind: "successor" as const }],
  });
  if (
    read("migration").includes(
      'In the `manifest.json` replace the `"browser_action"` and `"page_action"` fields with the `"action"` field.',
    )
  ) {
    for (const [name, keys] of [
      ["browser_action", ["availability", "migration"]],
      ["page_action", ["migration"]],
    ] as [string, Key[]][]) {
      if (name === "browser_action" && !read("availability").includes("## Availability ≤ MV2 ")) continue;
      key("chrome", keys, name, {
        event: "removed",
        title: "Chrome Manifest V3 replaces the " + name + " key",
        summary: 'Chrome directs Manifest V3 extensions to replace the "' + name + '" manifest field with "action".',
        ...action("chrome"),
      });
    }
  }
  if (
    /<th scope="row">Manifest version<\/th> <td>2<\/td>/u.test(read("firefoxAction")) &&
    read("firefoxAction").includes("This key is replaced by [`action`]")
  ) {
    key("firefox", ["firefoxAction"], "browser_action", {
      event: "removed",
      title: "Firefox Manifest V3 replaces the browser_action key",
      summary: 'Mozilla documents "browser_action" for Manifest V2 and replaces it with "action" in Manifest V3.',
      ...action("firefox"),
    });
  }
  if (read("firefoxStyles").includes("Support for `browser_style` in Manifest V3 is deprecated.")) {
    key("firefox", ["firefoxStyles"], "browser_style", {
      event: "deprecated",
      title: "Firefox browser_style is deprecated in Manifest V3",
      summary: "Mozilla states that support for the browser_style manifest property is deprecated in Manifest V3.",
      replacement: "Extension-provided CSS",
    });
  }
  if (read("serviceWorker").includes("In Manifest V3, background pages are replaced by a *service worker*.")) {
    const serviceWorker = {
      replacement: "background.service_worker",
      replacements: [
        {
          purl: prefix + "chrome/manifest-key/background.service_worker",
          name: "background.service_worker",
          kind: "successor" as const,
        },
      ],
    };
    for (const [name, statement, details] of [
      ["background.scripts", 'Replace `"background.scripts"` with `"background.service_worker"`', serviceWorker],
      ["background.page", 'replacing the `"background.page"`', serviceWorker],
      [
        "background.persistent",
        'Remove `"background.persistent"` from the `manifest.json`.',
        {
          noSuccessor: { reason: "vendor-names-none" as const, source: extensionSources.serviceWorker },
        },
      ],
    ] as const) {
      if (!read("serviceWorker").includes(statement)) continue;
      key("chrome", ["serviceWorker"], name, {
        event: "removed",
        singleSource: {
          reason: "second-source-unavailable",
          note: "developer.chrome.com refused automated reads (HTTP 403), and Google's repository source of the service worker migration page is the only Chrome statement recorded.",
        },
        title: "Chrome Manifest V3 drops the " + name + " key",
        summary: details.replacement
          ? 'Chrome replaces background pages with a service worker in Manifest V3. Use "background.service_worker" instead of "' +
            name +
            '".'
          : 'Chrome directs Manifest V3 extensions to remove "' + name + '" from the manifest.',
        ...details,
      });
    }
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
    rule.replacement !== claim.replacement ||
    !isDeepStrictEqual(rule.usage, claim.usage)
  )
    return;
  if (!Object.entries(claim).every(([k, v]) => isDeepStrictEqual(rule[k as keyof RegistryV2Rule], v))) return;
  return { location: rule.sources.map((s) => s.url).join(" and "), date: !!claim.deadline, authoritative: true };
}
