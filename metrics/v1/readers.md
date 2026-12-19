# Reader migration for Ebb 0.2.7

The [0.2.6 inventory](inventory.json) records the original users of each path. The [dispositions](removals.json) cover all 15 entries due in 0.2.7 from the [published register](https://github.com/velella-sh/ebb/blob/v0.2.6/schemas/deprecations.json). The [v1 migration notice](https://github.com/velella-sh/ebb/blob/v0.2.6/docs/API-STABILITY.md#v1-retirement) and [extension notice](https://github.com/velella-sh/ebb/blob/v0.2.6/DATA-CHANGELOG.md#optional-rule-fields-in-026) identify the replacements. The three CI surfaces due in 0.4.0 remain available.

Both readers already load the primary v2 release. Neither requires the separate v1 asset. No known consumer required a deferral.

| Reader | Revision tested | Tracking |
| --- | --- | --- |
| Go | [c7afbda](https://github.com/velella-sh/ebb-go/commit/c7afbda866145724622d934338386840f477c051) | [Bundle](https://github.com/velella-sh/ebb-go/issues/5), [rule fields](https://github.com/velella-sh/ebb-go/issues/6) |
| Python | [a33d177](https://github.com/velella-sh/ebb-python/commit/a33d177061e1c36da378b6c703c4f2ed296f26eb) | [Bundle](https://github.com/velella-sh/ebb-python/issues/8), [rule fields](https://github.com/velella-sh/ebb-python/issues/9) |

The clean install of the staged 0.2.7 tarball built a full bundle without a format argument. Its manifest declared `ebb.data-bundle.v2`, sequence 1 and content digest `sha256:32fb30362bf4480221b20ba2b35324c5c64a2876852efd0d5d4230ed23d58a64`. Both readers matched all 3,064 CLI queries on status, event, deadline and ordered rule IDs. The reader sample generator used the installed CLI's bundled data for this unsigned candidate. The packed legacy tests separately verify signed historical v2 assets and reject signed v1 input.
