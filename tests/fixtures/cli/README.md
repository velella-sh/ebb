# CLI observations for v0.2.7

The CLI sources and existing goldens at tag v0.2.7 (6df3b43e) match the
pre-change tree. The baseline run used Node 22, the signed 2026.12.04
bundle, 2026-12-16 UTC and no network. See
[the runner](../../../tools/testing/refresh-cli-golden.ts) for exact arguments,
stdin and substitutions for temporary paths and the package version.
The [deprecation register](../../../schemas/deprecations.json) excludes
replace, sources-of, status, freshness and the retiring Xeol workflow
from the retained set.

The two numbers give the observed default and JSON probe exits. The JSON
probe appends --json except for validate, which takes --format json.
Each fixture records both streams including whitespace and final newlines.

| Command | Exits | Observed output |
| --- | --- | --- |
| help, version | 0 / 0 | Usage or version text in both modes |
| check, as-of, check-all | 1 / 1 | Deprecated request package, single result or batch report |
| sbom enrich | 0 / 2 | CycloneDX document and stderr summary, rejects --json |
| bridge | 0 / 0 | Trivy summary in Markdown or JSON |
| replacement | 0 / 0 | Suggested alternatives |
| versions | 0 / 0 | Node release lines and recommendation |
| rules | 0 / 0 | Two request rules with ranges and sources |
| upcoming, forecast | 0 / 0 | One Node deadline, grouped by month in forecast |
| recent, stale | 0 / 0 | No recent events or overdue reviews |
| sources | 0 / 0 | Evidence and review metadata |
| verify | 0 / 0 | Valid bundle signature |
| update | 1 / 1 | Offline error on stderr |
| update --from | 0 / 0 | Local signed bundle installed |
| diff | 0 / 0 | Active data compared with itself |
| cache path, clear | 0 / 0 | Path or removal message in both modes |
| cache info | 0 / 0 | Cache metadata |
| data-status | 0 / 0 | Pinned data freshness |
| release-log | 0 / 0 | Empty log |
| validate | 0 / 0 | Valid declaration. Bare --json exits 2 |
| conformance producer, consumer | 0 / 2 | Passing document or adapter report, reject --json |
| mcp | 0 / 0 | JSON-RPC ping response |
| mcp --print-config, --self-test | 0 / 0 | Setup instructions or self-test status |

## Human output and recovery

Shared help used a flat list and omitted LTS filtering, SBOM predictions
and exit guidance. Group commands by task and keep standalone usage visible
through sbom, validate and conformance --help (all exit 0).
Use labelled ranges and deadlines in rules and align the previously
unlabelled release columns in versions.

For exit 2, replace nested Fix/Usage labels with the command syntax.
Supply the missing package, include a version after @ or as a separate
argument, or use a positive --months value. For an unknown command consult
ebb --help. For cache select path, info or clear. For an offline update
use a signed local bundle or enable networking.

The CLI has no SARIF writer in this release. The unsupported-sarif fixture
pins empty stdout, the format diagnostic and exit 2. There are no SARIF
report bytes to compare.

Run npm run test:cli-golden for the built CLI and node --test
dist/tests/exports/pack.test.js after building for a clean installed consumer.
Both compare the captured strings without parsing or reformatting JSON.
Use EBB_TEST_TARBALL to select an existing release candidate.
