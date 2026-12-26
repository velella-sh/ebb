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
