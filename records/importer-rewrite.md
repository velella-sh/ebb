# Importer system redesign (proposal)

Status: proposed for [#3233](https://github.com/velella-sh/ebb/issues/3233), part of [#2914](https://github.com/velella-sh/ebb/issues/2914). Not accepted. Sub-issues are filed after acceptance.

Snapshot: importer run 51942977563 (2026-12-26) and `metrics/precision/2026-12-24.json`.

## Current flow

1. Each importer drafts rules. Quarantine compares them with the registry and holds spikes and empty or failed sources.
2. Drafts pass the evidence gates, the accuracy check and the canary (`tools/safety/importer.ts`).
3. A run is clean when no draft failed, and accuracy and canary pass for promoted rules.
4. Three failed runs switch an importer off; two clean dry runs switch it on (`tools/safety/switches.ts`).
5. The weekly audit switches it off below 0.9 confirmed/sampled, or after two weeks of disagreements (`tools/precision/route.ts`).

## Root causes

| # | Cause | Verified | State |
| --- | --- | --- | --- |
| R1 | One failed draft makes the whole run not clean, so a healthy source is switched off. | `clean = Object.keys(failed).length === 0` | Fixed: at most `failedDrafts` (10) rejections are clean when another draft passed |
| R2 | Statements the registry keeps on purpose counted as failed drafts. In vendor feeds the same filter ran before anomaly detection, so a feed whose drafts were all retained looked empty. | Replayed `vendor-rhel`: 6 drafts, 6 retained | Fixed with this document |
| R3 | New drafts had no evidence. `pypi-status`, `pypi-inactive` and `java-2` recorded responses that the safety job ignored; most other importers recorded none. | `importer.ts` `expanded` list and `importers.yml` | Fixed with this document |
| R4 | Unverified rules count against the floor. Readers skipped every rule with a successor, and image tags had no reader. | Re-run of the 386 unverified rules | Partly fixed; rest open (step 3) |
| R5 | A `kubernetes-gates` spike is never confirmed: its sources pin the website commit, so all 154 change signatures differ on every run. `nuget-version-history` had only one spike run since #3047. | Compared two state commits: 154 ids, 0 equal signatures | `kubernetes-gates` fixed; `nuget-version-history` to be observed |
| R6 | A readable source that states nothing is "empty or failed" (`ci-images-1`). `swift-1` looked the same but its parser no longer matched the page. | Replayed both and read the live page | Fixed |
| R7 | The npm scan stopped at its request cap and uploaded no observation. | Job log | Already fixed on `main` (exit 75, artifact checkpoint) |
| R8 | A failed `deadlines` job skipped the importers. | Run 51942872848 | Already fixed on `main` |
| R9 | The switch state keeps a generic reason; the rule-level cause is only in job logs. | `switches.ts` | Open (step 5) |

`container-tags` also reported 11 removals with no drafts; the draft job is gated by `vars.EBB_CONTAINER_TAGS`, and its cause beyond that is not established.

## Target design

- **Source health decides the switch.** A run fails when the source cannot be read or parsed, or when failed drafts exceed a cap. A rejected draft is held by itself, reported, and retried.
- **Empty is a result.** An importer states that it parsed its source (a section or row count). Zero drafts from a parsed source is clean; zero parsed rows stays a failure.
- **Reasons are data.** The switch state and `metrics/safety/summary.json` record the blocking check and its counts.
- **Spikes get a reviewed path.** A held spike opens one pull request with a sample; merging it acknowledges the source hash.

## How safety is preserved

- Nothing that fails a gate is published. Step 1 changes what switches an importer off, not what is admitted.
- The 0.9 floor, the two-week disagreement switch, budgets, quarantine, canary and rollback switch stay.
- Switches change only through `switches.ts`. No step edits `switches.json`.

## Migration

Each step is one pull request. Steps 1, 2 and part of 3 are done.

1. Clean means a healthy source and at most N failed drafts. Done with N = 10, from a single run of reports; revisit after four weeks of `promotion-report` artifacts.
2. Importers report parsed row counts; anomaly detection uses them.
3. Add readers for the groups with no checkable rule, largest off groups first (`database-2`, `terraform-1`, `npm-deprecated`).
4. Reviewed acknowledgment for publisher spikes.
5. Record the blocking reason in switch state and the safety summary.

## Acceptance

- Four consecutive weekly runs with 0 importers off and 0 quarantines, reached through two clean dry runs.
- Every off switch names its blocking check.
- Precision floor unchanged.

## Off importers

| Importers | Blocked by |
| --- | --- |
| `java-1`, `php-1`, `serverless-1`, `shell-1`, `rustsec`, `rust-2`, `go-2`, `database-1`, `npm-version-depth` | R2 (retained rules), then R4 where precision is below the floor |
| `serverless-2` | R2, R4 (successor reader added) |
| `managed-azure-database`, `managed-google-database`, `managed-google-kubernetes` | R2 (`no-duplicate`); Azure also R4 (fixed) |
| `pypi-status`, `pypi-inactive`, `java-2` | R3, then R1 |
| `actions-archived`, `database-2`, `dotnet-1`, `managed-aws-database`, `helm-deprecated`, `endoflife-date`, `terraform-1`, `container-official-images` | R3, then R1 and R4 |
| `dotnet-2`, `php-2` | R1; `php-2` needs two audit weeks without disagreements |
| `container-tags` | R4 (fixed) |
| `vendor-rhel` | R2 (fixed) |
| `swift-1`, `ci-images-1` | R6 (fixed) |
| `kubernetes-gates`, `nuget-version-history` | R5 |
| `npm-deprecated`, `npm-deprecated-versions` | R4, R7 |
| `dart-1`, `distro-debian`, `managed-azure-kubernetes`, `osv`, `python-release-cycle`, `rust-1`, `vendor-sles` | R4 |
