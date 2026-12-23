export const HELP_TEXT: string = `ebb - The open almanac of software end-of-life

Usage:

Packages and reports
  ebb check <identifier> [version] [options] Check lifecycle status of a package
  ebb as-of <YYYY-MM-DD> <purl> [version]    Evaluate lifecycle status as of a specific date
  ebb check-all [file...] [options]          Batch check packages (file, stdin, SBOM)
  ebb sbom enrich <file> [--out <file>] [--format cyclonedx|spdx] [--predictions]
                                            Add lifecycle information to an SBOM
  ebb bridge <trivy|grype> <report|-> [options] Pair scanner report with lifecycle findings
  ebb replacement <purl> [version] [options] Show suggested replacement for a package
  ebb versions <purl> [options]              List release lines and recommend one
  ebb rules <purl> [options]                 List registered lifecycle rules for a package

Deadlines and evidence
  ebb upcoming [options]                     List upcoming end-of-life events
  ebb forecast [options]                     Forecast end-of-life events grouped by month
  ebb recent [options]                       List recent end-of-life events
  ebb timeline <purl> [version] [options]    Show lifecycle consequences and operation milestones
  ebb stale [options]                        List rules whose review window has expired
  ebb sources <rule-id> [options]            Show evidence sources and review status for a rule

Data and signatures
  ebb verify <file> [options]                Verify a data bundle or artifact signature
  ebb update [options]                       Update lifecycle data safely and reversibly
  ebb diff [from] [to] [options]             Compare two data releases, versions, or files
  ebb decision-diff <purl> [version]         Explain whether time or new evidence changed a verdict
  ebb cache <path|info|clear> [options]      Inspect or clear the lifecycle data cache
  ebb data-status [options]                  Show active lifecycle data freshness and origin
  ebb release-log [options]                  List signed data releases known to the local log

Conformance and integrations
  ebb conformance <producer|consumer>        Run Lifecycle Format conformance checks
  ebb validate [path] [--kind declaration|document] [--format text|json|github]
                                            Validate a lifecycle declaration or registry
  ebb mcp                                    Start the Model Context Protocol stdio server
  ebb mcp --print-config <agent>             Print MCP config snippet for an agent
  ebb mcp --self-test                        Verify MCP data load with one known check

Options:
  --format <text|markdown|json|xeol-json|ical|openmetrics> Output format (default: text)
  --json                        Shortcut for --format json where supported
                                For validate, use --format json
  --as-of <YYYY-MM-DD>          Reference date for time-travel lifecycle evaluation (UTC)
  --lts-only                    Show only LTS release lines (versions)
  --within <span|days>          Time window: 30d, 2w, 3m, 1y, or days (default: 90d)
  --fail-within <span|days>     Fail if a deadline falls within window (upcoming command)
  --months <count>              Forecast window in months (default: 12)
  --countdown                   Show live or static countdown view (upcoming command)
  --older-than <span|days>      Override review age for stale (e.g. 90d); default uses each registry
  --max-age <days>              Freshness warning threshold in days (default: 30)
  --ecosystem <name>            Filter by ecosystem (e.g. npm, python)
  --purl <purl>                 Filter by package URL
  --fail-on <threshold>         Fail threshold: scheduled, deprecated, unsupported, end-of-life, removed, error, none (default: deprecated)
  --fail-on-eol-found           Xeol-compatible failure flag (alias for --fail-on end-of-life)
  --lookahead <span|days>       Xeol-compatible lookahead window (none, 1d, 1w, 1m, 1y)
  --min-confidence <level>      Filter by minimum confidence: tentative, likely, confirmed
  --event <name>                Filter rules by event (rules command only)
  --signature <file>            Explicit signature file path (default: <file>.sigstore.json)
  --check                       Check for data updates without downloading
  --rollback                    Roll back to previous cached data version or bundled
  --if-older-than <span|days>   Skip update check if cached data is newer than window
  --channel <stable|next>       Update channel: stable (default) or next
  --allow-downgrade             Allow updating to an older data version
  --data-version <version>      Specify a data version to download
  --since <version>             Diff active data against a specific release log version
  --fetch                       Download older release bundle when diffing with --since
  --color                       Force colored output
  --no-color                    Disable colored output (respects NO_COLOR env)
  --no-hint                     Deprecated (no-op)
  --offline                     Run in offline mode; block any network requests
  --from <file>                 Update data from a local bundle file and adjacent signature
                                For decision-diff, the first day (YYYY-MM-DD)
  --to <date>                   Second day for decision-diff
  --from-data <snapshot>        First decision-diff snapshot: bundled, a data version, or a registry JSON file
  --to-data <snapshot>          Second decision-diff snapshot
  --delta <file>                Update data offline by rebuilding a target from a delta manifest
  --base <file>                 Base bundle for --delta (defaults to the active cached bundle)
  -q, --quiet                   Silence warnings on stderr
  -h, --help                    Show help
  -v, --version                 Show version

Exit codes:
  0  Command succeeded
  1  A policy threshold was met or the command reported a negative result or failure
  2  Check the arguments, input files and error details on stderr

Examples:
  ebb check pkg:npm/request@2.88.2
  ebb check node 16.0.0 --format markdown
  ebb check-all bom.json --json
  ebb check-all bom.json sbom.spdx.json
  cat purls.txt | ebb check-all --fail-on scheduled
  ebb replacement pkg:npm/request 2.88.2
  ebb versions node --as-of 2026-11-15
  ebb rules pkg:npm/express
  ebb sources npm.package.request.deprecated
  ebb validate lifecycle.json --format json
  ebb upcoming --within 90d --ecosystem npm
  ebb upcoming --purl pkg:npm/express --json
  ebb forecast --months 6
  ebb recent --within 30d
  ebb timeline pkg:generic/aws-lambda-runtime/nodejs22.x 1.0.0 --as-of 2027-06-01
  ebb stale --as-of 2026-11-14
  ebb stale --older-than 90d --json
  ebb verify dist/data/bundle.json
  ebb verify bundle.json --signature bundle.json.sigstore.json
  ebb update
  ebb update --check
  ebb update --rollback
  ebb diff
  ebb diff 2026.10.01 2026.10.16
  ebb diff --format markdown
  ebb decision-diff pkg:npm/request 2.88.2 --from 2026-06-01 --to 2026-07-01 --from-data bundled --to-data bundled
  ebb bridge trivy report.json
  grype alpine:3.14 -o json | ebb bridge grype -
`;
