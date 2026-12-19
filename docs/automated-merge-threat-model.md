# Automated data merges

Ebb maintainers protect the contents of main, the evidence attached to each rule, and the credentials that publish changes. A successful trigger identifies work to inspect. It does not establish that an observation, fork artifact or issue is trustworthy.

## Scope after v0.2.6

At [53a1fd79](https://github.com/velella-sh/ebb/tree/53a1fd7983f89a72f82d909ee31ebf35ce14ad14/.github/workflows) on 2026-12-19, main contained 71 workflow files. The Actions API listed 75 active entries, including two dynamic Dependabot entries and two paths absent from main (`temp-record-trail.yml` and `temp-wayback-diag.yml`). Recount with `git ls-files .github/workflows` and `gh api --paginate repos/velella-sh/ebb/actions/workflows --jq '.workflows[] | select(.state=="active") | .path'`. The review covers the following routes to registry changes. Release signing, package selection updates and manual maintainer merges are separate decisions.

### Scheduled importers

The importer maintainers own vendor parsing and promotion policy. [Schedule](../.github/workflows/schedule.yml) calls [importers](../.github/workflows/importers.yml) weekly. [Source monitoring](../.github/workflows/sources.yml) can also dispatch a run on main for missed observations. The schedule grants the importer call actions read and contents, issues and pull requests write. The call chain inherits secrets. [Shared importer jobs](../.github/workflows/_importer.yml) start with empty permissions. Observation and dry run use contents read and reference no secrets. Treat source JSON, hashes, evidence and generation status as data.

The proposal job has contents and pull requests write, including checkout credentials. It requires promotion on main outside dry run. The [safety action](../.github/actions/importer-safety/action.yml) checks the observation and manages state. [Promotion](../tools/safety/promote.sh) can close stale proposals on hold or clean. Only a candidate proceeds through branch protection checks, replay and head-bound auto-merge using `EBB_DATA_AUTOMATION_TOKEN`. Importer budgets, quarantine and pause rules apply instead of account allowances.

### Outside forks

Contribution maintainers own [inspection](../.github/workflows/contrib-verify.yml) and [verification](../.github/workflows/contrib-merge.yml). Inspection on pull requests uses contents read, base SHA, no persisted credentials and no install. [Diff inspection](../tools/contrib/diff.ts) reads Git objects for existing regular registry files. Treat even a successful run's artifact as untrusted.

The workflow-run or daily candidate job reads contents, pull requests, actions and issues. Verification uses trusted main without persisted credentials, adds statuses read and checks write, and changes issues to write. [Merge logic](../tools/contrib/merge.ts) matches the run, repository and head, streams only submission.json and checks PR identity. [Verification](../tools/contrib/verify.ts) compares the complete diff, enforces budgets, reruns safety checks and refreshes only reviewed HTTPS sources and archives. All live gates must pass. The automation secret is passed to publication and the post-merge provenance PR step. Publication rechecks the PR, author and required results and requests a squash of the verified SHA.

### Issue forms

Issue maintainers own [drafting](../.github/workflows/issue-to-rule.yml). The issues event runs trusted default-branch code with contents read and issues write. Only [the opener](../tools/issue-to-rule/open.ts) receives the automation secret for branch and PR creation alongside the issue token. It reads event JSON and rechecks the live form. Product and correction branches bind issue number, user ID, type and body. [Verification](../tools/issue-to-rule/verify.ts) regenerates the draft on main, compares the merge tree and runs safety checks. Edits invalidate the branch. The common publisher rereads the issue before merge.

Declaration requests enter the separate [declaration importer](../.github/workflows/declared-importer.yml). It checks ownership and pinned releases, uses contents and pull requests write, and passes the automation token to replies and publication, with a GitHub token fallback for publication. Publication requires the default branch and EBB_DECLARED_WEEKLY. This route uses importer policy, not the issue PR allowance.

### Shared contributor allowance

[The ledger](../tools/contrib/author.ts) counts rule IDs in first-parent contribution trailers over the preceding seven days by numeric fork PR author or original issue author. A rollback or precision disagreement in that author's history reduces five rules to one. Verification serializes candidates. Excess submissions get a neutral check and remain open for daily retry. Missing evidence or failed checks cannot authorize publication.

## Control matrix and release evidence for v0.2.7

| Control | Offline check | Residual risk and owner |
| --- | --- | --- |
| Trigger, checkout, write scopes and secret placement | [Workflow policy](../tests/workflows.test.ts) | Repository admins must review inherited secrets, actual token grants, branch rules and changes to trusted actions. YAML tests cannot attest to live settings. |
| Failed, empty or mismatched observations, quarantine and budgets | [Importer](../tests/safety/importer.test.ts) and [policy](../tests/safety/policy.test.ts) | Importer maintainers investigate persistent upstream errors. Consistent vendor data may still be wrong. |
| Registry-only input, missing data, fresh evidence and eligible submission | [Diff](../tests/contrib/diff.test.ts) and [live replay fixtures](../tests/contrib/verify.test.ts) | Data maintainers review new URLs, unavailable archives and ambiguous claims manually. |
| Allowance, deferral, check results and SHA-bound publication | [Author](../tests/contrib/author.test.ts) and [publisher](../tests/contrib/merge.test.ts) | Maintainers review rollback history and coordinated submissions. Account IDs do not establish unique people. |
| Malformed forms, evidence, edits and declaration pins | [Issue cases](../tests/issue-to-rule/forms.test.ts) | Issue maintainers review ownership changes and edits concurrent with publication. |

Replay with `npm run build` followed by `node --test dist/tests/workflows.test.js dist/tests/contrib/*.test.js dist/tests/issue-to-rule/*.test.js dist/tests/safety/*.test.js`. The [CI suite](../.github/workflows/ci.yml) runs these tests on pull requests.

[Contribution #2447](https://github.com/velella-sh/ebb/pull/2447) passed [inspection](https://github.com/velella-sh/ebb/actions/runs/50508897597) and [verification, publication and provenance follow-up](https://github.com/velella-sh/ebb/actions/runs/50508963677) for [the merged correction](https://github.com/velella-sh/ebb/commit/598faed1). This cross-repository rehearsal recorded outside=false. Independent contributor acceptance remains [separately tracked](../metrics/contrib/acceptance.md).
