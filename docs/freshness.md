---
title: "Data freshness policy"
description: "How Ebb measures data age, flags stale lifecycle rules, and ensures CI runs with up-to-date evidence."
layout: doc
permalink: /freshness/
---

Ebb is designed around evidence and trust. Lifecycle rules are only as good as their freshness. Outdated rules risk advising migrations on obsolete assumptions or missing newly deprecated packages.

To protect against quiet obsolescence, Ebb enforces a strict **Data Freshness Policy** across all its interfaces (CLI, GitHub Action, Static API, and SDK).

## How data age is computed

Ebb calculates the age of the lifecycle rules currently in use using `dataStatus()`:

$$\text{ageDays} = \max\left(0, \lfloor(\text{now} - \text{basis}) / 86400000\rfloor\right)$$

Where `basis` is:
- **`createdAt`** (ISO 8601 UTC timestamp) for downloaded bundles (`ebb update`).
- **`reviewedThrough`** (ISO calendar day) for bundled data shipped with the package release.

Every query, CLI check, and Action summary displays this basis and the resulting age in whole calendar days.

## Freshness thresholds and stale warnings

By default, evidence older than **30 days** is classified as `stale`:

```bash
ebb data-status
```

Output:
```text
Lifecycle data status:
  Source:           bundled (0.2.0)
  Reviewed through: 2026-11-15
  Data age:         3 days
  Freshness limit:  30 days
  Status:           fresh
```

When data exceeds the threshold:
- `dataStatus().stale` becomes `true`.
- A warning message is attached to `warnings`:
  `Data is 35 days old (exceeds 30d freshness threshold). Run 'ebb update' to refresh.`
- The CLI command `ebb data-status` exits with code `1`.
- A warning banner appears in CLI text, Markdown, and GitHub Action summaries.

### Configuring the threshold

You can adjust the freshness threshold to match your team's compliance window:

1. **Environment variable:**
   ```bash
   export EBB_DATA_MAX_AGE_DAYS=14
   ```

2. **CLI flag:**
   ```bash
   ebb data-status --max-age 14
   ebb check node 18.20.4 --max-age 14 # exit 1
   ```

3. **Programmatic option:**
   ```ts
   import { dataStatus } from "@velella/ebb/data-status";

   const status = dataStatus({ maxAgeDays: 14 });
   if (status.stale) {
     console.warn(`Data is ${status.ageDays}d old!`);
   }
   ```

## Keeping data fresh in CI

To ensure CI pipelines and automated scans always evaluate packages against fresh lifecycle data:

### 1. In GitHub Actions (`velella-sh/ebb`)

The GitHub Action uses bundled data or a verified bundle cached in the job. To refresh the data, run `ebb update` before the Action step.

```yaml
- name: Run Ebb Lifecycle Check
  uses: velella-sh/ebb@v0
  with:
    file: bom.json
    fail-on: deprecated
```

### 2. In CLI shell scripts

Run `ebb update` or `ebb update --check` before your test and scan suites:

<!-- example: network checks for and downloads signed data releases -->
```bash
# Check if a signed newer bundle is available
ebb update --check

# Download, verify with Sigstore, and apply
ebb update
```

### 3. Caching downloaded bundles

Ebb stores verified bundles in `~/.cache/ebb/data` (Linux) or `~/Library/Caches/ebb/data` (macOS). Cache this directory between CI jobs to avoid redundant network downloads:

```yaml
- name: Cache Ebb data
  uses: actions/cache@v4
  with:
    path: ~/.cache/ebb
    key: ebb-data-\{{ runner.os }}-\{{ steps.date.outputs.date }}
```

## Automated source health and verification

The automated source check verifies that cited evidence URLs remain reachable and that documented dates continue to appear in upstream sources. A passing check establishes reachability. Verify the scope and meaning of the evidence before refreshing the rule's review date.

### Source health statuses

Each cited source tracked by Ebb is evaluated against the following report statuses:

- **`ok`**: The source is reachable (HTTP 200), unchanged, and confirms rule claims.
- **`archived-only`**: The primary source is unreachable, but a verified snapshot exists at the recorded archive URL confirming the date.
- **`changed`**: The source has permanently redirected, updated its title, or changed structure from the locked reference.
- **`date-changed`**: A structured JSON source with a pointer resolved to a date that differs from the rule's recorded deadline.
- **`date-missing`**: The rule records a deadline date, but that date was not found in the source text or HTML.
- **`unreachable`**: The server returned an HTTP error (404, 500) or timed out, and no archive fallback is available.
- **`blocked`**: The source returned an anti-bot challenge (such as Cloudflare or HTTP 403) and cannot be verified automatically.
- **`unrecorded`**: The source is cited in a rule but not yet locked in `registry/sources.lock.json`.
- **`stale`**: The rule has not been verified against its evidence within its registry's configured review window (`maxReviewAgeDays`).

### Current source health counts

<!-- ebb-source-status-counts:start -->
| Status | Count | Description |
|---|---|---|
| `ok` | 363 | Reachable and verified unchanged |
| `archived-only` | 0 | Unreachable primary, verified via archive snapshot |
| `changed` | 0 | Title or URL redirected |
| `date-changed` | 0 | Structured pointer value differs from rule date |
| `date-missing` | 0 | Stated deadline not found in source text |
| `unreachable` | 0 | HTTP error or connection timeout |
| `blocked` | 0 | Anti-bot challenge or unverified response |
| `unrecorded` | 3197 | Cited in a rule but not yet locked |
| `stale` | 0 | Past evidence verification window |
<!-- ebb-source-status-counts:end -->


## Stale rule review

`stale(options?)` lists lifecycle rules whose last evidence verification is older than the registry's freshness window, and rules that will cross that window soon. Scanning a repository never calls this — only maintainers, CI, and the weekly issue do.

```ts
import { stale } from "@velella/ebb";
```

> [!TIP]
> Pass `asOf` or `clock` in tests so the report never depends on wall-clock time.

---

### Review policy

1. **Every rule has a review window.** Registries declare `freshness.maxReviewAgeDays` (default **365** when omitted). A rule is stale when `ageDays > maxReviewAgeDays`, matching `registry.staleRules`.
2. **`provenance.reviewedAt` is the clock.** Update it after the person or automation checks the rule against its sources.
3. **Reading data never marks rules stale.** Freshness is a maintainer signal, not part of `check()` results.
4. **Target: zero stale rules on `main`.** The weekly workflow opens one issue when any rule is stale or will become stale within 30 days. Claim a checkbox, verify the source, bump `reviewedAt`, and open a small PR.
5. **Do not bulk-bump dates.** A review without reading the source is not a review.

As of the v0.4.0 `stale` work, the bundled registries report **0** stale rules at a fixed `asOf` of `2026-11-14`.

---

### TypeScript API

```ts
import { stale } from "@velella/ebb";

const report = stale({ asOf: "2029-01-01" });
const entry = report.stale.find(({ ruleId }) => ruleId === "npm.package.request.deprecated");
if (entry) {
  console.log(`Review due: ${entry.reviewDue}`);
  for (const check of entry.checks ?? []) {
    console.log(`${check.check}: ${check.result} (${check.at}, ${check.tool})`);
  }
}
```

Each finding includes `reviewDue`, the last day in the review window.
The rule becomes stale on the following UTC day. When an evidence trail is
recorded, the finding also returns the original `checks` entries.

#### Options

| Option | Type | Default | Description |
|---|---|---|---|
| `olderThan` | `string \| number` | per-registry | Override every registry window (`90`, `"90d"`, `"2w"`, …). |
| `asOf` | `string` | UTC today | Reference day (`YYYY-MM-DD`). |
| `clock` | `() => Date` | `() => new Date()` | Used only when `asOf` is omitted. |
| `rules` | `RegistryV2Rule[]` | bundled | Injected rules (tests). |
| `registries` | `RegistryV2[]` | bundled | Supplies rules and `maxReviewAgeDays`. |
| `maxReviewAgeDays` | `number \| Record<string, number>` | — | Override when injecting rules without registries. |
| `soonWithin` | `string \| number` | `30` | How far ahead `staleSoon` looks. |

#### Return value

```ts
export interface StaleResult {
  readonly schemaVersion: "ebb.stale.v1";
  readonly asOf: string;
  readonly olderThan: string | null;
  readonly soonWithin: string;
  readonly stale: readonly StaleFinding[];
  readonly staleSoon: readonly StaleFinding[];
  readonly counts: {
    readonly stale: number;
    readonly staleSoon: number;
    readonly fresh: number;
    readonly total: number;
  };
}

export interface StaleFinding {
  readonly ruleId: string;
  readonly ecosystem: string;
  readonly title: string;
  readonly reviewedAt: string;
  readonly reviewDue?: string | undefined;
  readonly checks?: Readonly<NonNullable<Provenance["checks"]>> | undefined;
  readonly reviewer: string;
  readonly ageDays: number;
  readonly maxReviewAgeDays: number;
  readonly daysUntilStale: number;
  readonly purl: string;
}
```

---

### CLI usage

```bash
# Use each registry's freshness window
ebb stale

# Fixed day for reproducible CI
ebb stale --as-of 2026-11-14

# Override the window
ebb stale --older-than 90d --json

# How far ahead "soon" looks (default 30d)
ebb stale --within 14d --format markdown
```

Exit code `1` when at least one rule is already stale; `0` when the list is empty (soon-only still exits `0`).

---

### Weekly workflow

[`.github/workflows/stale-rules.yml`](https://github.com/velella-sh/ebb/blob/main/.github/workflows/stale-rules.yml) runs every Monday, writes `stale-rules.json` for the badge endpoint, and opens or updates **one** issue labeled `good first issue` with the stale and soon-stale checklists.

The shields endpoint file is `stale-rules.json` (produced by `npm run badges` / the Badges workflow).

## What you can rely on

- **Reading data never uses the network.** Loading rules, looking up a purl, and verifying a bundle read local files only. The only function that connects to anything is `updateData()` (`@velella/ebb/data-update`), and it runs only when the caller calls it.
- **Downloaded data is verified before it is used, every time it is loaded.** If it cannot be verified, Ebb uses the data shipped with the installed package and says why. It never loads data it could not verify.
- **The age of the evidence is visible.** `getDataStatus()` reports which data is active, where it came from, and how old it is, and marks it stale after 30 days.
- **The data version can be pinned** for reproducible results.
- **No account, no telemetry.** Updating asks a public release list and downloads public files. Nothing about the caller is sent.

## Using it from code

<!-- example: network downloads signed data releases -->
```ts
import { updateData } from "@velella/ebb/data-update";
import { configureActiveData, getActiveData } from "@velella/ebb/data-source";
import { getDataStatus } from "@velella/ebb/data-status";

await updateData();                                  // fetch and verify the newest signed bundle
await updateData({ version: "2026.10.01" });         // fetch exactly that bundle, without making it active
configureActiveData({ pinnedVersion: "2026.10.01" }); // use exactly that bundle ("bundled" for the shipped data)
const data = await getActiveData();                  // what lookup, check, and exports read
const status = await getDataStatus();                // source, version, age, stale flag
```

The active data has one of three sources: **bundled** (shipped with the package), **cache** (the newest verified download), or **pinned** (the version asked for). Its age is counted from when a downloaded bundle was built, or from the newest review date among the rules for bundled data. Anything Ebb refused on the way is in the active data's `warnings`. `check` stays synchronous: it resolves the same active set through a sync path over local files only, never the network.

### Updating

`updateData()` lists this repository's `data-v…` releases, picks the newest one that has a bundle and a signature, downloads both (https only, with size limits and timeouts), verifies them completely, and only then stores them in the cache and makes them active. If anything is wrong the previous data stays active and nothing is written.

It refuses a bundle that is older than the active one (a replayed old bundle would roll the rules back), a bundle the installed package already beats, and anything that fails verification. Three bundles are kept.

Downloads honor `HTTP_PROXY`, `HTTPS_PROXY`, and `NO_PROXY` (Node.js 22.21 or newer). To use a mirror, point `EBB_DATA_URL` at its release list.

### Pinning

A pin selects exactly bundle `X` from the cache, or `bundled` for the data shipped with the package. Unlike the automatic choice, a pin that cannot be met throws a `DataPinError` instead of quietly using something else; its `missing` flag says the bundle is not in the cache yet, so the caller can tell the user to download it. A pinned bundle is verified like any other and is used whatever its age.

### Where the data is stored and cache layout

The cache directory is resolved per platform (`src/cache-paths.ts`):
- **macOS**: `~/Library/Caches/ebb`
- **Linux / other**: `$XDG_CACHE_HOME/ebb` or `~/.cache/ebb`
- **Windows**: `%LOCALAPPDATA%\ebb\Cache` (or `%USERPROFILE%\AppData\Local\ebb\Cache`)

The `EBB_DATA_DIR` environment variable overrides this path entirely on any platform.

#### Directory layout

Within the cache directory, lifecycle data is stored in the `data/` subdirectory:

```text
<cache-dir>/
└── data/
    ├── active.json                    # Points to the currently active version: {"version": "..."}
    ├── previous.json                  # Records previous active version for rollback: {"version": "..."}
    ├── release-log.jsonl              # Local append-only chain of verified releases
    ├── releases-etag.txt              # ETag from the last releases query for conditional HTTP requests
    ├── .lock                          # Concurrency lock during data updates
    └── <version>/                     # Versioned directory for each bundle (e.g. 2026.11.11/)
        ├── bundle.json                # Complete lifecycle data bundle (rules, registries, shas)
        └── bundle.json.sigstore.json  # Sigstore keyless signature bundle
```

#### What `update` and `rollback` write

- **`update`** (`src/data-update.ts`):
  1. Acquires a file lock (`data/.lock`) to prevent concurrent updates from racing or corrupting the cache.
  2. Stages the downloaded bundle and signature atomically in `<cache-dir>/data/<version>/` via a temporary staging directory (`<version>.<pid>.new`).
  3. Preserves the currently active version in `data/previous.json` before switching.
  4. Atomically writes the new active version pointer to `data/active.json`.
  5. Updates the local `data/release-log.jsonl` if the release supplies a verified log.
  6. Stores the HTTP `ETag` in `data/releases-etag.txt` to avoid redundant downloads on subsequent checks.
  7. Prunes older cached versions, retaining the 3 most recent bundles.
  8. Releases the lock.
- **`rollback`** (`src/data-update.ts`):
  1. Acquires the file lock.
  2. Reads `data/previous.json` (or inspects `data/` for the most recent earlier cached version).
  3. Points `data/active.json` to the previous version and removes `data/previous.json`. If no earlier cached version exists, removes both `data/active.json` and `data/previous.json` so Ebb falls back to bundled data shipped with the package.
  4. Releases the lock.

Deleting the cache directory or clearing it with `ebb cache clear` returns Ebb to using the bundled data.

## Updating lifecycle data (`update` and `rollback`)

Ebb separates software release lifecycles from data releases. You do not need to install a new npm package release to get fresh lifecycle rules.

### Safe, atomic update

<!-- example: network downloads signed data before checking and rolling back -->
```ts
import { update, rollback } from "@velella/ebb/data-update";

// Fetch the newest verified data release
const result = await update();
console.log(result.status); // "updated" | "up-to-date"
console.log(result.to.version); // e.g. "2026.10.20"

// Check for updates without downloading
const check = await update({ check: true });
if (check.status === "update-available") {
  console.log(`Update available: ${check.to.version}`);
}

// Roll back to previous cached data or bundled data
const reverted = await rollback();
console.log(reverted.status); // "rolled-back"
```

CLI:
<!-- example: network checks for and downloads signed data releases -->
```bash
# Update active lifecycle data
ebb update

# Check for updates without writing to disk
ebb update --check
```

<!-- example: illustrative requires a previously downloaded active bundle -->
```bash
# Roll back to the previous version
ebb update --rollback
```

### Safety guarantees
- **Zero network on import:** Ebb never checks for updates automatically or phones home. Network requests occur solely when `update()` or `ebb update` is explicitly called.
- **Offline signature verification:** The downloaded bundle is completely verified against Sigstore before anything is written to the user cache.
- **Atomic staging:** Downloads stage into an isolated PID-tagged directory and swap via atomic filesystem rename, ensuring no half-written state if interrupted.
- **Rollback protection:** Downgrading to older sequence numbers or timestamps is rejected unless `--allow-downgrade` is provided.

---

## Comparing data releases (`diff`)

`diff()` compares two lifecycle data versions, bundles, dates, or active data and reports all added, changed, removed, and renamed rules with field-level delta tracking.

<!-- example: illustrative compares specific versions only available after downloading them -->
```ts
import { diff, formatDiffMarkdown } from "@velella/ebb/diff";

// Compare two releases
const result = await diff("2026.10.01", "2026.10.16");
console.log(result.summary); // { added: 12, changed: 3, removed: 0, renamed: 1 }

// Generate Markdown release notes
const markdown = formatDiffMarkdown(result);
console.log(markdown);
```

### CLI diff
```bash
# Compare bundled data to active data
ebb diff
```

<!-- example: illustrative requires previously downloaded data releases -->
```bash
# Compare two versions
ebb diff 2026.10.01 2026.10.16

# Generate Markdown release notes
ebb diff 2026.10.01 2026.10.16 --format markdown
```

### Renamed rule tracking
`diff` identifies renamed rules both from explicit declarations (`renamedFrom`, `x-renamed-from`) and heuristically when a rule in the same ecosystem retains its package URL and event under a new identifier, preventing false churn in release notes.
