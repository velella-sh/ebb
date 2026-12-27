---
title: Verify an Ebb release
description: Verify the provenance and exact bytes of an Ebb package, data bundle and release log.
layout: doc
permalink: /verify/
---

Ebb publishes and signs lifecycle data separately from the npm package. The data release workflow verifies each bundle and the accompanying release log with Sigstore Cosign before publication. The same checks can be run on the downloaded files.

## 0.2.8 release checklist

- Compare the [depth-first review](depth-review.md) with the tagged registries and candidate evidence using the replay command on that page.
- Confirm that the [public report](https://velella.sh/ebb/depth-review/) matches the generated page after deployment.
- Check the [decision log](https://github.com/velella-sh/ebb/blob/main/DECISIONS.md#depth-first-roadmap-review) for the owner's decision and rationale before closing the review.

## Verify the published snapshot and release log

This example uses [data-v2026.11.11](https://github.com/velella-sh/ebb/releases/tag/data-v2026.11.11). Run it in an empty directory with the [GitHub CLI](https://cli.github.com/) and [Cosign](https://docs.sigstore.dev/cosign/system_config/installation/) installed.

```bash
version=2026.11.11
gh release download "data-v$version" --repo velella-sh/ebb \
  --pattern "ebb-data-$version*.json" \
  --pattern 'release-log.jsonl*' --pattern SHA256SUMS
sha256sum --check SHA256SUMS

issuer=https://token.actions.githubusercontent.com
identity='^https://github\.com/velella-sh/ebb/\.github/workflows/data-release\.yml@refs/(?:tags/data-v\d{4}\.\d{2}\.\d{2}(?:\.\d+)?|heads/main)$'
for artifact in "ebb-data-$version.json" release-log.jsonl; do
  cosign verify-blob --bundle "${artifact}.sigstore.json" \
    --certificate-oidc-issuer "$issuer" \
    --certificate-identity-regexp "$identity" "$artifact" || exit 1
done
```

Success requires `Verified OK` for both files. Replace the version when checking a newer data release. The identity and issuer limits come from the [data-release workflow](https://github.com/velella-sh/ebb/blob/main/.github/workflows/data-release.yml). The checksum checks transfer integrity. Cosign binds the bytes to Ebb's release workflow.

After verifying both signatures, compare the bundle's SHA-256 to the signed log's `bundleSha256` for that version. Consumers can use Ebb's [offline verification and chained release log](https://velella.sh/ebb/verify/#trust-model-and-verification) with a package version that supports the bundle's format.

## Download the newest signed data

The newest data release is also published at one fixed address. It changes with each data release, so use a [dated release](https://github.com/velella-sh/ebb/releases) when you need the same bytes again.

| File      | Address                                                                                                |
| :-------- | :----------------------------------------------------------------------------------------------------- |
| Bundle    | `https://github.com/velella-sh/ebb/releases/download/data-latest/ebb-data-latest.json`               |
| Signature | `https://github.com/velella-sh/ebb/releases/download/data-latest/ebb-data-latest.json.sigstore.json` |
| SHA-256   | `https://github.com/velella-sh/ebb/releases/download/data-latest/ebb-data-latest.json.sha256`        |

The signed [release log](#release-log) is next to them as `release-log.jsonl` and `release-log.jsonl.sigstore.json`. In an empty directory, with Cosign and Ebb installed:

<!-- example: network downloads the published data release and needs Cosign -->
```bash
set -euo pipefail
base=https://github.com/velella-sh/ebb/releases/download/data-latest
for file in ebb-data-latest.json ebb-data-latest.json.sigstore.json ebb-data-latest.json.sha256 \
  release-log.jsonl release-log.jsonl.sigstore.json; do
  curl --fail --location --silent --show-error --remote-name "$base/$file"
done
sha256sum --check ebb-data-latest.json.sha256

issuer=https://token.actions.githubusercontent.com
identity='^https://github\.com/velella-sh/ebb/\.github/workflows/data-release\.yml@refs/(?:tags/data-v\d{4}\.\d{2}\.\d{2}(?:\.\d+)?|heads/main)$'
for artifact in ebb-data-latest.json release-log.jsonl; do
  cosign verify-blob --bundle "${artifact}.sigstore.json" \
    --certificate-oidc-issuer "$issuer" \
    --certificate-identity-regexp "$identity" "$artifact"
done

ebb update --from ebb-data-latest.json
```

The files are replaced one at a time. If a check fails during a publication, download them all again.

A valid signature does not show that a file is the newest one: an older signed bundle also verifies. `ebb update --from` refuses a bundle older than the data already in its cache, and checks that the release log next to the bundle continues the history it has seen. A first install has nothing to compare with. If you do not use Ebb, store the last `manifest.sequence` you accepted and reject a lower one. Do not pass `--allow-downgrade` in automation.

## Verify provenance and rebuild an attested data bundle

For data releases that include `release-provenance.sigstore.json`, use the published tag to resolve the exact source commit. Run these commands in Bash with the GitHub CLI, Git, Node.js 24 and npm installed. Replace `VERSION` with the published data version, including its revision suffix if present.

```bash
set -euo pipefail
repo=velella-sh/ebb
version=VERSION
tag="data-v$version"
bundle="ebb-data-$version.json"
work=$(mktemp -d)

gh release download "$tag" --repo "$repo" --dir "$work" \
  --pattern "$bundle" --pattern release-provenance.sigstore.json
git clone --depth 1 --branch "$tag" "https://github.com/$repo.git" "$work/source"
commit=$(git -C "$work/source" rev-parse HEAD)
gh attestation verify "$work/$bundle" --bundle "$work/release-provenance.sigstore.json" \
  --repo "$repo" --signer-workflow "$repo/.github/workflows/data-release.yml" \
  --source-digest "$commit"

cd "$work/source"
npm ci
npm run build --silent
created_at=$(TZ=UTC git log -1 --format=%cd --date=format-local:%Y-%m-%dT%H:%M:%SZ)
sequence=$(node -p 'require(process.argv[1]).manifest.sequence' "$work/$bundle")
args=(--created-at "$created_at" --sequence "$sequence")
day=${created_at:0:10}
day=${day//-/.}
if [[ "$version" == "$day."* ]]; then args+=(--revision "${version#"$day."}"); fi
node dist/tools/release/build-data-bundle.js "${args[@]}" --out "$work/rebuilt.json"
cmp "$work/$bundle" "$work/rebuilt.json"
```

`cmp` exits successfully only when the two files are byte-identical. The sequence is taken from the attested bundle because it depends on the signed release log at publication. Per-ecosystem bundles use the same inputs plus `--ecosystem <name>`. Continue using Cosign for the consumer signature and the release log; provenance independently binds the published bytes to the builder and source commit.

## Verify an npm and GitHub package release

Use the version from a [GitHub release](https://github.com/velella-sh/ebb/releases) that includes the npm tarball, its checksum and its `sigstore.json` attestation. In an empty directory containing no other packages, replace `PACKAGE_VERSION` with that release's version.

```bash
version=PACKAGE_VERSION
tag="v$version"
tarball="velella-ebb-$version.tgz"
repo=velella-sh/ebb

gh release download "$tag" --repo "$repo" --pattern "$tarball*"
sha256sum --check "$tarball.sha256"
gh attestation verify "$tarball" --bundle "$tarball.sigstore.json" \
  --repo "$repo" --signer-workflow "$repo/.github/workflows/release.yml" \
  --source-ref "refs/tags/$tag"

mkdir npm-registry
cd npm-registry
npm pack "@velella/ebb@$version"
cmp "../$tarball" "$tarball"
npm init -y >/dev/null
npm install "@velella/ebb@$version" --save-exact --ignore-scripts --no-audit --no-fund
npm audit signatures
test "$(npm view "@velella/ebb@$version" dist.attestations.provenance.predicateType)" = https://slsa.dev/provenance/v1
```

The [package release workflow](https://github.com/velella-sh/ebb/blob/main/.github/workflows/release.yml) checks the source commit as well as the workflow and release tag. It compares the bytes obtained from npm with the tarball it built. It also checks the latest signed data release with the Cosign commands above.

The [release signature audit](https://github.com/velella-sh/ebb/actions/workflows/release-signatures.yml) checks the uploaded payloads, including checksum files and reports. The `.intoto.jsonl` asset is the signed envelope from the verified Sigstore bundle, exposed in the format Scorecard's release check recognizes. Recent releases made before full attestation may have valid signatures but lack original build provenance. Signing downloaded historical bytes cannot establish how those bytes were built.

For the 0.2.5 supply-chain check, the release verification workflow records `metrics/scorecard/after-0.2.5.json` once the public [Scorecard API](https://api.securityscorecards.dev/projects/github.com/velella-sh/ebb) reports a run at or after publication. The same evidence pull request enables the live Scorecard badge in the README. If the report says the public result is pending, rerun **Verify release** with tag `v0.2.5` after the API updates. Compare the result with `metrics/scorecard/baseline-0.2.5.json`; the snapshot includes the API's reason for each check below 10.

## Check a release candidate

A pull request that changes the release workflow builds and measures a candidate tarball. Clean consumer tests install that exact tarball and exercise the public exports, CLI, MCP server and scanner bridge. The job summary records the source commit, tarball checksum and test counts. The workflow uploads the tarball and its checksum as the `npm-release` artifact after the tests pass without skips.

A maintainer can run the Release workflow on `main` to repeat those checks. To also record candidate build provenance in GitHub's attestation store, explicitly set the `attest` input to true. That run verifies the candidate's workflow, branch and commit and supplies the signed bundle as the separate `npm-provenance` workflow artifact. A manual run builds artifacts without publishing a package or GitHub release.

## How Ebb verifies lifecycle evidence

### 1. Every Rule Has an Official Source

A rule in Ebb is not a subjective opinion or community guess. Every rule requires an authoritative source: a vendor end-of-life announcement, an official release schedule, or a package registry deprecation notice.

- **Schema enforcement**: The JSON Schema requires a non-empty `sources` array with valid URLs, titles, and access timestamps: [`schemas/registry.v2.schema.json`](https://github.com/velella-sh/ebb/blob/main/schemas/registry.v2.schema.json).
- **Validation**: Enforced on every pull request by `npm run lint:rules` via [`tools/rules/changed-rules.ts`](https://github.com/velella-sh/ebb/blob/main/tools/rules/changed-rules.ts).
- **Automated test**: Tested in [`tests/registry.test.ts`](https://github.com/velella-sh/ebb/blob/main/tests/registry.test.ts).

#### Independent evidence coverage

The snapshot as of 2026-12-05 contained 922 rules. Of those, 432 had one entry in their source array. Excluding aggregator citations raises that to 436. Removing duplicates that differ only by URL parameters, fragment or a trailing slash raises it to 437. Counting shared npm metadata, PyPI project status and GitHub raw and rendered views only once raises it to 500. Excluding generic documentation about registry flags brings it to 516.

Two documents can come from the same official publisher. The second document must state the claim itself. A mirrored page, a link to the original statement, or a guide that only explains how to read a registry flag adds no independent evidence.

<!-- source-independence: start -->
| Coverage | Baseline (2026-12-05) | After (2026-12-06) |
| --- | ---: | ---: |
| Rules | 922 | 2666 |
| One independent source | 516 | 1620 |
| Two or more independent sources | 406 | 1046 |
| No independent source | 0 | 0 |
| Cite an aggregator | 31 | 31 |
| Sole publisher recorded | 0 | 1461 |
| Second source unavailable | 0 | 162 |
<!-- source-independence: end -->

The machine-readable reports give a per-registry breakdown for the [baseline](https://github.com/velella-sh/ebb/blob/main/metrics/sources/baseline-2026-12.json) and the [0.2.2 candidate](https://github.com/velella-sh/ebb/blob/main/metrics/sources/after-0.2.2.json).

### 2. Every Rule Has a Named Reviewer

Every rule records an explicit maintainer audit trail under `provenance`:

- `reviewer`: The GitHub or automation handle that verified the evidence against upstream documentation.
- `reviewedAt`: The date the rule was verified.
- `observedAt`: The date the upstream event was published or observed.

Unreviewed, anonymous, or placeholder reviewers are rejected by schema validation.

- **Schema definition**: [`schemas/rule.schema.json`](https://github.com/velella-sh/ebb/blob/main/schemas/rule.schema.json).
- **Linter test**: Verified by [`tests/rule-lint.test.ts`](https://github.com/velella-sh/ebb/blob/main/tests/rule-lint.test.ts).

### 3. Weekly Machine Checks

Evidence can drift: upstream links move, pages return 404s, or dates change. Ebb runs continuous automated health checks:

- **Source link and content audit**: Every evidence URL is pinned in [`registry/sources.lock.json`](https://github.com/velella-sh/ebb/blob/main/registry/sources.lock.json) with its final redirect URL and page title.
- **Continuous checking workflow**: [`.github/workflows/sources.yml`](https://github.com/velella-sh/ebb/blob/main/.github/workflows/sources.yml) runs [`tools/sources/check-sources.ts`](https://github.com/velella-sh/ebb/blob/main/tools/sources/check-sources.ts) weekly to flag moved, dead, or redirected sources.
- **Stale rule audit**: [`.github/workflows/stale-rules.yml`](https://github.com/velella-sh/ebb/blob/main/.github/workflows/stale-rules.yml) detects any rule whose review date exceeds the registry's review age window (default: 365 days).
- **Automated test**: Enforced in [`tests/stale.test.ts`](https://github.com/velella-sh/ebb/blob/main/tests/stale.test.ts).

### 4. Confidence Levels

Not all upstream claims have the same certainty. Ebb scores each rule with an explicit confidence level (`confirmed`, `likely`, or `estimated`) based on source authority and version precision:

- `confirmed`: Explicit vendor statement with an exact deadline and specific VERS version range.
- `likely`: Authoritative registry flag (e.g. npm deprecated flag) without a published schedule.
- `estimated`: Derived from cadence patterns or upstream roadmaps with estimated precision.

Evaluation logic and criteria are implemented in [`src/confidence.ts`](https://github.com/velella-sh/ebb/blob/main/src/confidence.ts), documented in [`docs/confidence.md`](confidence.md), and tested in [`tests/confidence.test.ts`](https://github.com/velella-sh/ebb/blob/main/tests/confidence.test.ts).

### 5. Cryptographically Signed Data Releases

Ebb publishes updated lifecycle data bundles independently of package releases. Every bundle is cryptographically signed using Sigstore Cosign. Follow the [steps above](#verify-the-published-snapshot-and-release-log) on a published data release or consult the [Scorecard result and plan](https://velella.sh/ebb/scorecard/).

- **Keyless signing**: Signed in GitHub Actions using OpenID Connect identity tokens in [`.github/workflows/data-release.yml`](https://github.com/velella-sh/ebb/blob/main/.github/workflows/data-release.yml).
- **Offline bundle verification**: Verification executes completely offline using the bundled Sigstore trusted root in [`data/`](https://github.com/velella-sh/ebb/blob/main/data/).
- **Verification engine**: Implemented in [`src/verify.ts`](https://github.com/velella-sh/ebb/blob/main/src/verify.ts) and [`src/data-signature.ts`](https://github.com/velella-sh/ebb/blob/main/src/data-signature.ts).
- **Automated test**: Tested in [`tests/verify.test.ts`](https://github.com/velella-sh/ebb/blob/main/tests/verify.test.ts) and [`tests/data-bundle.test.ts`](https://github.com/velella-sh/ebb/blob/main/tests/data-bundle.test.ts).

### Maintainer Disclosure and Project Limits

Ebb is currently maintained by a single primary maintainer ([@arminazimi](https://github.com/arminazimi)).

We do not claim independent third-party audits or a secondary human review team that does not exist today. Instead, Ebb relies on:

1. **Strict machine schemas**: Automated JSON Schema gates prevent malformed or unreferenced rules from entering the tree.
2. **Deterministic tests**: Over 1,400 automated unit, conformance, and property tests run on every pull request.
3. **Weekly automated source monitoring**: Continuous bots detect link rot and outdated evidence.
4. **Transparent provenance**: Every single rule links directly to its primary source so consumers can inspect and verify claims independently.

## Trust model and verification

A bundle is signed with **Sigstore keyless signing**. There is no long-lived signing key to steal or lose: the release workflow proves who it is to Sigstore with a short-lived GitHub identity token, receives a certificate that lasts minutes, signs the bundle, and the signature is recorded in a public transparency log.

Ebb accepts a bundle only if **all** of these hold, checked offline:

1. The signature verifies against the exact bytes downloaded (certificate chain, validity period, transparency-log inclusion).
2. The signer is this repository's release workflow: issuer `https://token.actions.githubusercontent.com` and an identity matching

   ```text
   ^https://github\.com/velella-sh/ebb/\.github/workflows/data-release\.yml@refs/(?:tags/data-v\d{4}\.\d{2}\.\d{2}(?:\.\d+)?|heads/main)$
   ```

   A valid signature from any other workflow, repository, or branch is refused.
3. The format is one Ebb understands (v1 or v2) and its `minimumEbbVersion` is not newer than the installed package.
4. The bundle is complete, and every file matches its digest and size, with nothing missing or extra.
5. **Rollback guard**: A bundle with a sequence number, creation date, or version older than the currently active data is rejected to prevent rollback attacks.

### Verification API

Cryptographic bundle verification is exported from the `@velella/ebb/data` subpath:

<!-- example: illustrative takes a signed bundle and trusted-root JSON supplied by the caller -->
```ts
import { verify, refreshTrustedRoot } from "@velella/ebb/data";

// Verify offline with bundled Sigstore trusted root
const { bundle, signer } = verify(bundleBytes, signatureJson);
console.log(`Verified bundle ${bundle.manifest.version} signed by ${signer.identity}`);

// Optionally refresh trusted root CA safely
refreshTrustedRoot(customTrustedRootJson);
```

The signed delta recipe in [Incremental data updates](spec/incremental-data-updates.md#elf-incr-03) is additive. A base must match the exact previous bytes; bounded copy ranges, output size and memory budget are checked before staging, reconstructed bytes pass full `verifyDataBundle` signature and integrity verification, and any failure leaves the active cache untouched. An online update falls back to the full signed bundle when a delta is absent or the active base is incompatible.

<!-- example: illustrative verifies a delta against an explicit base and target signature -->
```ts
import { readFile } from "node:fs/promises";
import {
  checkDeltaTargetSignature,
  parseDataDelta,
  reconstructDataDelta,
} from "@velella/ebb/data";
import { verifyDataBundle } from "@velella/ebb/data";

const delta = parseDataDelta(await readFile("ebb-data-2026.12.21.delta.json"));
const base = await readFile("ebb-data-2026.12.20.json");
const signature = await readFile("ebb-data-2026.12.21.json.sigstore.json", "utf8");
const targetBytes = reconstructDataDelta(delta, base);
checkDeltaTargetSignature(delta, Buffer.from(signature));
const { bundle } = verifyDataBundle(targetBytes, signature);
console.log(bundle.manifest.version, bundle.manifest.contentDigest);
```

### Historic bundles and as-of lookup

`loadBundle()` reads signed v2 bundles and returns it in the current contract, with every rule ready for a reproducible historical lookup. It checks the signature and every digest on the published bytes first. Only then does it normalize a legacy bundle, so a changed or unsigned bundle is rejected before normalization.

<!-- example: illustrative takes a published bundle and its signature supplied by the caller -->
```ts
import { asOf } from "@velella/ebb";
import { loadBundle } from "@velella/ebb/data";

const { rules, legacy } = loadBundle(bundleBytes, signatureJson);
const verdict = asOf("2026-11-20", { rules }).check("pkg:npm/uuid", "9.0.0");
console.log(verdict.status, legacy);
```

Supported published bundles, each replayed from its signed release in CI and from the exact `npm pack` tarball:

| Release | Format | Normalization |
| --- | --- | --- |
| `data-v2026.12.03` | `ebb.data-bundle.v2` | None |
| `data-v2026.12.04` | `ebb.data-bundle.v2` | None |

Use Ebb 0.2.6 to verify the historical v1 asset from `data-v2026.11.11`. Only bundles that need Ebb older than 0.2.1 are normalized, and only a missing `provenance.method` is filled in; any other defect still rejects the bundle. The signed digests keep describing the published bytes. Bundles that predate the `infrastructure` registry load without it. The expected verdicts live in `tests/fixtures/published-bundles/expected.json`.

The npm package ships `registry/github-actions-shas.json`, so a commit-SHA pin such as `pkg:github/actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd` resolves to its release tag offline, from the bundled data and from a pinned historic bundle.

### CLI verification

Verify any downloaded bundle or release artifact directly using the CLI:

<!-- example: illustrative requires a locally downloaded signed bundle -->
:::terminal
$ ebb verify dist/data/bundle.json
Verified: dist/data/bundle.json
Status: valid
Signer: https://github.com/velella-sh/ebb/.github/workflows/data-release.yml@refs/heads/main
Issuer: https://token.actions.githubusercontent.com
Version: 2026.10.16 (ebb.data-bundle.v2)
Sequence: 1
Digest: sha256:7f...
Files: 26
:::

Or output machine-readable JSON:

<!-- example: illustrative requires a locally downloaded signed bundle -->
:::terminal
$ ebb verify dist/data/bundle.json --signature dist/data/bundle.json.sigstore.json --json
:::

The certificates and log keys come from the Sigstore public-good trusted root, which ships in the package (`data/sigstore-trusted-root.json`) so that verification needs no network. That is also why consumers should keep Ebb reasonably current: if Sigstore rotates its keys and the root in the installed package is too old, signatures made after the rotation stop verifying. Ebb then falls back to its bundled data and says so; it does not skip the check.

To check a release by hand with [cosign](https://docs.sigstore.dev/):

:::terminal
$ cosign verify-blob \
  --bundle ebb-data-2026.10.16.json.sigstore.json \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/velella-sh/ebb/\.github/workflows/data-release\.yml@refs/(?:tags/data-v\d{4}\.\d{2}\.\d{2}(?:\.\d+)?|heads/main)$' \
  ebb-data-2026.10.16.json
:::

### What this does not protect against

- A compromise of the repository's release workflow or of a maintainer with permission to push a `data-v…` tag: the workflow would sign whatever it was given. Rule changes are reviewed before they reach `main`, and the signature proves where a bundle came from, not that its contents are correct.
- A compromised `@velella/ebb` package: the trusted root and the signer identity are part of the package you installed.
- Wrong evidence. Signing says who published a rule, not that the claim is true; each rule cites its sources and review date for that reason.

### Release log

Every data release also publishes `release-log.jsonl`, a tamper-evident log of all data releases so far, with its own keyless signature (`release-log.jsonl.sigstore.json`). Each line is one release: version, `contentDigest`, the SHA-256 of the bundle file, the build time, the hash of the previous line, and its own hash. Because every entry commits to the one before it, changing, removing, or reordering a past release changes every later hash.

You can follow data releases in four ways:
1. **[Changelog page](/data-changelog/)**: Full release notes with links to rule definitions.
2. **[Atom feed](/data-changelog.atom)**: Real-time syndication feed.
3. **CLI [`ebb release-log`](/cli#ebb-release-log-options)**: Inspect local release history and digests.
4. **Static API [`/releases.json`](/static-api)**: Machine-readable release listing with change counts.

The updater accepts optional release history when the log and its detached signature are both present. It verifies the signature and checks that the log extends the last authenticated copy in the cache. An invalid signature or a changed, removed, or reordered entry leaves the active data intact. The independently signed data bundle can still be used when the optional history is absent.

The release workflow downloads the previous release's log, refuses one that does not verify, appends the new bundle, and requires the result to extend the old log before signing it.

Check a log, and optionally that it extends an older copy you kept:

```bash
gh release download data-vYYYY.MM.DD --repo velella-sh/ebb --pattern 'release-log.jsonl*'
node dist/tools/release/data-release-log.js check release-log.jsonl --previous older-release-log.jsonl
```

## Publishing a bundle

Ebb publishes lifecycle data bundles automatically on a weekly schedule and on demand. The release pipeline is orchestrated by [`.github/workflows/data-release.yml`](https://github.com/velella-sh/ebb/blob/main/.github/workflows/data-release.yml).

### Weekly schedule and change detection

- **Schedule**: The workflow runs automatically every Wednesday at 07:00 UTC (`0 7 * * 3`), after the Monday source-freshness check and Tuesday importers.
- **Branch protection**: Scheduled runs execute exclusively against the `main` branch.
- **Change detection**: Before building, the workflow checks `tools/release/data-release-needed.js` against the latest entry in `release-log.jsonl`. If the bundle content digest is unchanged, the workflow halts early without creating a release or noise.

### Release quality gates

Before building or signing any bundle, strict data quality gates must pass:
1. `npm run check` and rule linting (`npm run lint:rules`) must pass with zero errors.
2. The release downloads `source-report.json` from the latest completed source freshness run on `main` and validates it. The release stops if the report is unavailable, invalid, or contains any `date-changed` findings. The workflow records the reason in its step summary.

### Naming conventions and same-day releases

- **Standard name**: Dated by the release commit's UTC date as `YYYY.MM.DD` (for example, `2026.11.20`), corresponding to git tag `data-vYYYY.MM.DD`.
- **Same-day releases**: If a second or subsequent release is required on the same day, `.N` is appended (for example, `2026.11.20.1`, `2026.11.20.2`).
- **Ordering**: Version comparison treats unadorned dates as earlier than same-day revisions: `2026.11.20` < `2026.11.20.1` < `2026.11.20.2` < `2026.11.21`.

### Triggering a release by hand

You can trigger a data release manually in two ways:
1. **Pushing a tag**: Push a tag matching `data-vYYYY.MM.DD` or `data-vYYYY.MM.DD.N`.
2. **Workflow dispatch**: Run the workflow manually on `main` from the GitHub Actions tab or CLI:
   ```bash
   # Dry run (builds, signs, and uploads artifact out/ without publishing):
   gh workflow run data-release.yml --ref main -f dry_run=true

   # Live release:
   gh workflow run data-release.yml --ref main -f dry_run=false
   ```

### Post-release verification on a clean runner

After publishing a real release:
1. A fresh verification job (`verify`) spins up on a clean `ubuntu-latest` runner with no access to build files.
2. It uses the public npm CLI when it supports `update` and `verify`. Older public versions trigger a clean CLI build from the release commit.
3. It downloads the exact newly published version into a fresh cache and verifies that cached bundle. Any update or cryptographic verification failure fails the job.

### Shipping fresh data in the npm package

After a data release, the workflow looks up the current public npm version of `@velella/ebb`. When it matches the version in the release checkout, the workflow bumps the patch version and opens `chore/data-${VERSION}` with the release notes and data diff. If the versions differ or npm cannot be reached, the workflow skips the patch PR and preserves the version in the checkout. The repository maintainer merges the patch PR and publishes the package.

### When a release fails

- **Automated issue tracking**: If a scheduled run fails at any step, the workflow creates an issue with label `area: release, priority: P0` citing the failing run and job status.
- **Deduplication**: If a failure issue is already open, subsequent failing scheduled runs add a comment to that issue rather than opening duplicate issues.
- **Automatic resolution**: When the next scheduled run succeeds, the open failure issue is closed automatically.
- **Manual dry runs**: Dry runs never open failure issues; inspect the Action execution logs directly.

### Correcting an errant release

Published data bundles are cryptographically signed, immutable, and appended to the transparency log and hash chain. Never attempt to delete or unpublish a released bundle. To correct errors in a published release, fix the underlying registry rules on `main` and publish a new data release (`YYYY.MM.DD.N`), which supersedes the earlier release and propagates cleanly via `ebb update`.

### npm distribution tags (`dist-tags`)

The npm package `@velella/ebb` follows strict tag rules:
- `latest` always points to the newest stable release.
- `next` is reserved exclusively for prereleases (e.g. `0.1.0-rc.1`) and is cleared or pointed to stable when a stable version is released.
- Release workflows never leave `next` pointing to an outdated prerelease when a newer stable version exists.
