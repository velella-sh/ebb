---
layout: default
title: Web API removals
permalink: /spec/web-api-removals/
---

# Web API removals

`rulesFor()` answers what a browser vendor documents about one web API in one execution context.

- A symbol is `pkg:generic/web-api/<browser>/<context>/symbol/<Interface.member>`, such as `pkg:generic/web-api/firefox/window/symbol/MutationEvent`. The browser is `chrome`, `firefox` or `safari`. The context is `window` or `worker`. Extension APIs keep their `pkg:generic/browser-extension/` identifiers.
- The version is the browser release. A `removed` rule starts at the first release whose vendor notes document the removal. A `deprecated` rule records an announcement or a default disablement. A trial or a flag never creates a `removed` rule.
- A documented restoration closes the range, so earlier releases keep their answer.
- No rule means unknown. A removal in one engine says nothing about another, including other Chromium browsers.

The sources are pinned copies of the [Firefox release notes](https://github.com/mdn/content/tree/main/files/en-us/mozilla/firefox/releases), Chrome's [deprecation posts](https://github.com/GoogleChrome/developer.chrome.com/tree/main/site/en/blog) and the [Safari release notes](https://developer.apple.com/documentation/safari-release-notes). [Coverage](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/web-api-removals.json) lists verified and unresolved symbols for a fixed cohort.
