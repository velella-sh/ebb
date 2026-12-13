---
title: "Which version should I install"
description: "Ask Ebb which release lines it knows for a runtime or package, and which line it would take."
layout: doc
permalink: /pick-version/
---

# Which version should I install

`supportedVersions` answers a different question from `check`. `check` says whether one version has a lifecycle rule. `supportedVersions` lists the release lines those rules name and recommends the line whose known end date is furthest ahead, when that date is more than 180 days away.

`complete` is true only when a rule covers every version, or the numbered lines from the oldest known line through the newest have no gap. A note that Ebb has no rule past the last line does not by itself make the answer incomplete. Ebb does not call a line supported: the reason states the end date it knows.

The reference day below is 15 November 2026. Pass `--as-of` or `asOf` so the answer does not move when the clock does.

## Library

```ts
import { supportedVersions } from "@velella/ebb";

const node = supportedVersions("node", { asOf: "2026-11-15" });
// node.recommendation.lineId === "26.x"
// node.complete === true
// node.lines includes 22.x, ending 2027-04-30

const python = supportedVersions("python", { asOf: "2026-11-15" });
// python.recommendation.lineId === "3.15"

const request = supportedVersions("pkg:npm/request", { asOf: "2026-11-15" });
// request.lines[0].id === "*"
// request.recommendation === null
// every known line has already ended
```

Each line carries `releaseDate` (the day the vendor started it) and `lts: true` when a vendor designates it long-term support. Both are omitted when no rule records them; absent `lts` means unknown or not designated. Pass `ltsOnly: true` (`--lts-only` on the CLI, `lts_only` for MCP) to recommend only lines with `lts: true`. When none qualifies the recommendation is `null` and `reason` says so. Defaults are unchanged.

The same call works from the browser entry. `asOf("2026-11-15").supportedVersions("node")` uses that day and does not read the clock.

## Command line

```bash
npx @velella/ebb versions node --as-of 2026-11-15
npx @velella/ebb versions python --as-of 2026-11-15 --format markdown
npx @velella/ebb versions pkg:npm/request --as-of 2026-11-15 --json
```

Text output marks the chosen line with the word `recommended`. An unknown component prints an empty line list and exits 0.

## MCP

Call `pick_version` before choosing a runtime or a major version. Pass `purl` and, when the answer must be repeatable, `as_of`. The text content is JSON with a short `summary` plus the library result, so existing clients that read `content[].text` keep working. `structuredContent` is that same library result, without the summary.

```json
{ "purl": "node", "as_of": "2026-11-15" }
```

The recommendation is `26.x`. The lines run from `18.x` through `26.x`, and `complete` is true.

```json
{ "purl": "python", "as_of": "2026-11-15" }
```

The recommendation is `3.15`. The lines run from `3.11` through `3.15`.

```json
{ "purl": "pkg:npm/request", "as_of": "2026-11-15" }
```

The only line is `*`. The recommendation is null, because that line ended on 2020-02-11.

## Static API

Each component file includes a `versions` object built with the same function: `asOf`, `complete`, `reason`, `recommendation`, `notes`, and `lines`. The summary uses rules observed by the UTC day in the file's `generatedAt` timestamp.
