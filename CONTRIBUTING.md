# Contributing to Ebb

Start with [Add a product in five minutes](https://velella.sh/ebb/add-a-product/) and run `npm run new-rule` to draft a rule and its cases. The [full rule format](docs/RULES.md) explains the evidence requirements.

Most contributions are one of these:

- **A new rule**, meaning a deprecation, end of support, end of life, or removal that an authoritative source announces. Follow [docs/RULES.md](docs/RULES.md).
- **A correction** to an existing rule: a wrong version range, a moved source, a date that changed. Update the rule, its `sources[].accessedAt`, and its `provenance.reviewedAt`.
- **A library API removal** in React, Django, pandas or a new library. Follow [library API removals](docs/library-api-removals.md).
- **An importer** that drafts rules from a machine-readable source. See [docs/IMPORTERS.md](docs/IMPORTERS.md).
- **Library code**, such as purl and VERS handling or data loading and verification.

## Before you open a pull request

```bash
npm ci
npm run check        # formatting and every test
npm run test:fast    # quicker local loop: skips test files recorded at 30s or more
npm run lint:rules   # every registry and every case
```

A rule is accepted when the required evidence gates and CI safety checks pass. A rule change also needs cases in `cases/<ecosystem>.json`: one version the rule must match and one it must not.

## Tools and measurements

Place scripts under the relevant feature in `tools/`. For example, `rules/` contains rule commands, `rule-checks/` discovers checks, and `testing/` runs the suite. Keep [the caller inventory](metrics/tools/inventory.json) current when changing entry points, tests, workflows or documented commands.

Save reports as `metrics/<topic>/<name>.json` with a lowercase name and the `schemaVersion`, `measuredAt` and `commit` fields. Use [the metrics format](metrics/README.md) for lists and unknown values. Record moves in `metrics/renames.json`. The release check runs the layout tests included in `npm run check`.

## What a rule needs

- An authoritative source, such as the vendor's own announcement, release schedule, or registry flag. A blog post or a forum answer is not one.
- The exact versions the source covers, and the event in the source's own words.
- A reproducible evidence trail from the versioned gates. Run `node dist/tools/rules/review-trail.js --write <rule-id>` after recording the source evidence. A passing run records the derived confidence and gate version in the rule.

If the source is vague about versions, the event, or a date, open an issue instead of guessing.

## Automatic review for outside forks

See the [automated merge threat model](docs/automated-merge-threat-model.md) for permissions, evidence checks and release results.

Open a ready PR against main that changes only existing `registry/<ecosystem>.json` files or [numbered registry shards](docs/RULES.md#registry-ownership). Keep the registry metadata and existing IDs intact. Submit additions or corrections with a passing review trail. The matching cases and evidence needed for offline replay must already exist on main. When a change needs new cases, a new source, a removal or code, include the necessary files and use ordinary review.

The verifier checks the entire diff, refreshes the reviewed source and archive URLs, and reruns evidence, change limits, accuracy and canary checks. Each new head requires fresh verification.

One failing rule holds the whole PR: nothing is merged in part, and the bot does not close it. The **Contribution evidence** check reports the result:

- **Verified**: every gate passed. The bot merges once the required checks pass.
- **Manual review needed**: a gate failed or a source was unavailable. Open the linked run, fix the rule and push again. Open PRs are also retried daily.
- **Carried to next allowance**: the rules passed but exceed your allowance. You do not need to do anything.

GitHub may ask a maintainer to approve the first workflow run of an account that is new to GitHub. A PR that needed that approval is not counted as merged with no manual step.

The rolling seven-day allowance is five rules per GitHub account, reduced to one after a rollback or precision disagreement. Over-limit submissions stay open for daily retry. Split a batch larger than your entire allowance. Once the checks pass, the bot merges the verified SHA and opens a gated provenance follow-up. Weekly results and the [first independent fork check](metrics/contrib/acceptance.md) are recorded under `metrics/contrib/`.

## Code path

Contributors and autonomous agents working on library or tool code should follow [AGENTS.md](AGENTS.md):
1. Claim an open issue labeled `type:task`.
2. Branch from `main` with a descriptive name (e.g. `feat/issue-number-description`).
3. Run `npm run check`, `npm run api:check`, `npm run lint:rules`, and `npm run size`.
4. Open a pull request using the standard pull request template.

## Ground rules

- Library code never uses the network, except `updateData()` when a caller asks for it. Tools and importers may.
- No new runtime dependency without a reason in the pull request.
- One change per pull request.

## GitHub Actions

`schedule.yml` owns the data schedules. The Monday run checks sources, reverifies rules, refreshes the review trail and scans for vendor drift. It waits for data pull requests to merge between stages. The release checks that every detected merge is an ancestor of its checkout on `main`. Daily source checks and the existing monthly selection jobs also enter through `schedule.yml`. Manual dispatchers remain available for targeted runs; the release check only counts a complete Monday run started by the scheduler.

Use `_importer.yml` for standard draft or promotion jobs. Importers with specialized collection can publish an observation artifact for its promotion job. Selection callers keep ranking and review logic and pass their uploaded artifact name as `importer` with `operation: selection`. The declaration importer uses `operation: declared`. End-to-end callers use `_e2e.yml` to build and install the packed package in a clean fixture repository; tool-specific assertions and release operations stay in the callers.

After a scheduled Monday publication, check the release-check summary and download the `weekly-cycle` artifact. Review its job links, release tag, checkout and merged commits before committing the included `after.json` under `metrics/workflows/` and linking the run in the release verification. A manual run or a week without a publication cannot supply this evidence.

When editing workflows, run `actionlint -shellcheck='' -pyflakes=''` and `npm run check`. Keep action references pinned to commit SHAs and give each job only the permissions its steps require. The baseline inventory in `metrics/workflows/inventory.json` records the 90-day run history and permission limits; `metrics/workflows/after.json` records the resulting layout and scheduled acceptance evidence. Generate a fresh baseline with `npm run build --silent` followed by `node dist/tools/workflows/inventory.js velella-sh/ebb <revision>`.

By contributing you agree that your code is licensed under MIT and your data under CC BY 4.0, as the rest of the repository is.

### Releasing

Closing the next `vX.Y.Z` milestone releases it. The version and evidence pull requests and the release tag use `EBB_DATA_AUTOMATION_TOKEN`, so their checks and the release run start without approval. The account behind that token needs contents and pull-request write access here and membership of the `@velella` scope on JSR. `NPM_TOKEN` must be able to write `@velella/ebb`; it moves the `next` tag and deprecates a failed release.

### Testing lifecycle issue automation on a fork

Use a dedicated fork with Actions enabled, the same checks on main and a fork-scoped `EBB_DATA_AUTOMATION_TOKEN` that can push, open and merge PRs, and reply to issues. Create the `new-product` label and set the repository variable `EBB_ISSUE_TEST=true` to opt in. Submit a [product form](.github/ISSUE_TEMPLATE/new-product.yml) backed by a verifiable vendor notice. A passing run should open a local data PR, verify the issue author's allowance and close the issue only after merge. The fork cannot use this path to merge into the upstream repository. Only upstream checks the rollout milestone and records public acceptance.

## Issue and pull request triage

The [repository autopilot](docs/LABELS.md#repository-autopilot) labels issues and pull requests, replies with next steps, links exact duplicates to the older discussion and updates eligible green auto-merge branches. If you see a waiting-on-author warning, reply in the thread within seven days to keep it open. Maintainers should remove `waiting-on-author` when work is back with the project.

The bot records the first eligible examples in [release check #2370](https://github.com/velella-sh/ebb/issues/2370). Look for the public labeled issue with its bot reply and the closed duplicate linking to the original in [#2338](https://github.com/velella-sh/ebb/issues/2338). Both examples must come from genuine outside submissions. Maintainer tests do not count.
