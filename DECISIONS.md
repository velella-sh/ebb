# Project decisions

## Depth-first roadmap review

**Owner decision, 2026-12-19.** Keep improving existing coverage as the default priority. Consider new coverage alongside fixes to existing rules when the evidence supports it.

The [roadmap review](docs/depth-review.md) compares v0.2.3 through the v0.2.8 development candidate. From v0.2.7 to the candidate, the [release measurements](metrics/milestones/0.2.8.json) show structured successors rising from 1,566 to 1,579 at a steady total of 3,064 rules. The [installed reader comparison](metrics/precision/false-positive-hunt.md) found two false positives in 12 negative cases on v0.2.7 and none on the candidate. Both retained all 36 expected warnings.

These improvements and 338 unresolved cases justify continued attention to existing coverage. The targeted checks cannot estimate production error rates, and the project lacks maintainer hours and comparable costs for expansion. The evidence therefore cannot justify deferring every new coverage proposal.

This decision resolves [#2498](https://github.com/velella-sh/ebb/issues/2498) and the [depth-first review](https://github.com/velella-sh/ebb/issues/2471).

## Release 0.3.0 with switched-off importers

**Owner decision, 2026-12-23.** Publish 0.3.0 while automatic importers are switched off and quarantines are open. The `safety-checks` condition reports both counts for this version only and still requires a summary no older than 14 days. Later versions need zero of both again. [#2914](https://github.com/velella-sh/ebb/issues/2914) tracks bringing every importer back and removing the exception.

## Release 0.3.1 with switched-off importers

**Owner decision, 2026-12-25.** Publish 0.3.1 while automatic importers are switched off and quarantines are open. The `safety-checks` condition reports both counts for this version only and still requires a summary no older than 14 days. Later versions need zero of both again. [#2914](https://github.com/velella-sh/ebb/issues/2914) tracks bringing every importer back and removing the exception.

## Release 0.3.2 with switched-off importers

**Owner decision, 2026-12-27.** Publish 0.3.2 while automatic importers are switched off and quarantines are open. The `safety-checks` condition reports both counts for this version and still requires a summary no older than 14 days. Versions after 0.3.2 need zero of both again. [#2914](https://github.com/velella-sh/ebb/issues/2914) moved to the 0.3.3 milestone and tracks bringing every importer back and removing the exception.

## Release 0.3.3 with switched-off importers

**Owner decision, 2026-12-28.** Publish 0.3.3 while automatic importers are switched off and quarantines are open. The `safety-checks` condition reports both counts for this version and still requires a summary no older than 14 days. Versions after 0.3.3 need zero of both again. [#2914](https://github.com/velella-sh/ebb/issues/2914) and the other open 0.3.3 issues moved to the 0.3.4 milestone.

## Tagging 0.3.3 by hand

**2026-12-28.** The `v0.3.3` tag is pushed by hand instead of by `release-prepare.yml`. The committed Scorecard result turned seven days old while the version pull request (#3375) was being checked, so the tag job refused the version commit. The tag goes on the next `main` commit, which carries the refreshed result and whose checks all pass.

## Tagging 0.3.2 by hand

**2026-12-27.** The `v0.3.2` tag is pushed by hand instead of by `release-prepare.yml`. The version pull request (#3242) merged while its packed smoke test was failing. The fix (#3243) merged 90 seconds later, which cancelled CI on the version commit, so the tag job refused it. A later manual [dispatch](https://github.com/velella-sh/ebb/actions/runs/52021876856) failed because the version was already bumped, and left a failed `Check release conditions` check on that head. The tag goes on a later `main` commit whose checks all pass and that contains the smoke test fix.

## Release 0.3.2 without post-release evidence

**Owner decision, 2026-12-27.** Record 0.3.2 like 0.3.1: a compact entry and report, without the post-release verification evidence. The tagged commit has no coverage artifact, because the `coverage` job was skipped on it and cancelled on the version commit, and no site deployment of its own. Public package verification passed. Later versions need the full evidence.
