# Installed check() canary for 0.2.8

On 2026-12-19 we replayed the same 48 queries with the public npm release and
a release tarball built from e5cbf94ac37f1c428afea14fa52b34af2205925c plus
the Maven reader fix in this change. Both packages report version 0.2.7.
The test fixes the reference day to 2026-12-19.

| Installed package | False positives / expected negatives | Intended warnings retained |
| --- | --- | --- |
| npm 0.2.7 | 2/12 (16.7%) | 36/36 |
| Candidate | 0/12 (0%) | 36/36 |

The two errors were synthetic boundary probes. The 34 pinned public observations
had zero unexpected verdicts on either build. This targeted rate does not estimate
production prevalence. We count each observation once, including repeated lockfile
findings. A negative requires `ok` and zero matches. A positive requires a warning
containing the expected rule ID. This does not measure duplicate warnings, event
severity, dates or replacement accuracy.

## Corpus and dispositions

- **Source** — The [30 reviewed findings](../tools/repo-scan/reviews/2026-12-05.json)
  from [#1538](https://github.com/velella-sh/ebb/issues/1538) retain the commits,
  paths and rule IDs in the [scan sample](../tools/repo-scan/canary-sample.json).
  All 23 distinct package versions had a nonempty `versions[version].deprecated`
  in their registry.npmjs.org package documents on the measurement day. Keep
  all warnings. The 27 development-only findings and three production findings
  describe dependency scope, which check() does not infer.
- **Identity** — Four [pinned actions](../tests/action-canary/pinned-action-refs.json)
  from astral-sh/uv and psf/requests extend the original sample. All four stay
  clear. A synthetic scoped @example/uuid must also stay clear at the same
  version that triggers a warning for unscoped uuid.
- **Range** — Keep the four distro warnings and four out-of-range controls in
  the scan sample. The uuid 11.0.0 control falls outside the through-10 rule.
- **Evaluation** — The inclusive Hibernate Core 8.0.0.Beta1 and Hibernate
  Validator 9.0.0.Beta3 relocation bounds still warn. Appending `+vendor`
  puts each probe above the upper bound under [Maven ComparableVersion](https://maven.apache.org/ref/3.9.9/xref/org/apache/maven/artifact/versioning/ComparableVersion.html).
  The reader stripped the suffix before comparison. Retaining it fixes both
  reports without changing the registry.

The GitHub issue search for “false positive” and “false-positive” returned
the epic, its three tasks and #1538. No additional user reproductions surfaced.
The [precision audit](../metrics/precision/2026-12-19.json) lists 41 disagreements
by ID and 776 unverified entries across 1,238 sampled rules. Keep unverified
entries out of the denominator for lack of independent confirmation. The
following dispositions cover each disagreement by its audit group.

| Groups | Count | Disposition |
| --- | ---: | --- |
| aws-rds, managed-aws-database, vendor-rds-postgres, managed-google-kubernetes | 22 | Defer to vendor schedule review. The audit gives no specific unaffected component version and a schedule discrepancy alone cannot establish one. |
| go-2, php-2, pypi-inactive | 7 | Require the module directive, abandonment flag or package status at the affected version before changing coverage. No failing version was supplied. |
| npm-deprecated | 12 | Keep the verified sample warnings. The verifier also checks event and successor, so a disagreement alone cannot identify an unaffected version. Leave broader version coverage and metadata for registry review. |

## Replay

From a clean checkout with dependencies installed, use two empty sibling
directories and the compiled [corpus](../tests/check/false-positive-corpus.ts).
The regular test suite asserts zero candidate failures.

```sh
npm run build
root=$PWD
tmp=$(mktemp -d)
mkdir "$tmp/baseline" "$tmp/candidate"
npm install --ignore-scripts --prefix "$tmp/baseline" @velella/ebb@0.2.7
npm run pack:release --silent -- "$tmp/candidate"
npm install --ignore-scripts --prefix "$tmp/candidate" "$tmp/candidate/"*.tgz
for app in baseline candidate; do
  (cd "$tmp/$app" && node --input-type=module - "$root" <<'JS'
import { check } from "@velella/ebb";
process.chdir(process.argv[2]);
const { measure } = await import(process.cwd() + "/dist/tests/check/false-positive-corpus.js");
console.log(JSON.stringify(measure(check)));
JS
  )
done
```

npm lockfile integrity values (SHA-512, base64)

- Baseline `0d50WXQ74qLqlSAvAkYQxZse2u9rowawEYfaUgMyuKcoriJMLp4EbJMRul/DXrERLrw/WOti57psX7i5CaGhUw==`
- Candidate `kN5Ru2WAsQTuXsyNsbVptJdTx2ab5mExX5SaTn1dg1x55LKDmi14DBgKlbMsk6A7lDhqFTaLP5z/S2zdflwG2A==`
