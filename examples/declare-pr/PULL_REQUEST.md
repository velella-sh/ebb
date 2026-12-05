Add a `lifecycle.json` that reflects [PROJECT]'s [published support policy]([POLICY_URL]). Dependency scanners and SBOM tools can use it to identify the relevant dates for installed versions.

This adds one file and no dependency. The maintainers own the dates and can update the file when the policy changes. If you want an optional CI check, the [declaration guide](https://velella.sh/ebb/lifecycle-file/#check-a-declaration-in-ci) includes a pinned GitHub Action.

Proposed declaration:

[DRAFT]
