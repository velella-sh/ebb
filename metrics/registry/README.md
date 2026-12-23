# Registry layout acceptance for 0.2.7

The baseline is the main commit after 0.2.6 in [layout.json](layout.json). Its source sizes are in bytes. The shard inventory records the migration of seven ecosystems into 37 files. The largest measured shard is 796,345 bytes.

Two fresh consumers installed separate release tarballs from that commit and the migration. All 28 subpaths returned the same export names, ordered IDs and complete documents (3,064 rules). All 4,516 calls to the installed root check function returned equal results at the fixed date in the report. The hashes are SHA-256 of JSON.stringify output. The verdict input includes the PURL and version from each case in file order.

To replay on the migration commit, run from a clean checkout with npm dependencies installed. Run the same probe against the baseline tarball by substituting its path during installation. Later rule changes require a new baseline.

```sh
npm run build
consumer=$(mktemp -d)
npm run pack:release -- "$consumer"
(cd "$consumer" && npm install --no-audit --no-fund --ignore-scripts ./*.tgz)
cp tests/fixtures/registry-layout.ts "$consumer/"
node --experimental-strip-types "$consumer/registry-layout.ts"
```

## Generated text review for 0.2.7

[Normalization inventory](normalization.json) compares the first post-sharding main revision with the candidate based on the subsequent identity-policy merge. The latter changed the gate version to 23 without changing registry data. Count assembled rules once. Divide the sum of the registry byte counts from `npm run size` (including indexes) by the rule count. The tarball shrank by 1,637 bytes. The .NET registry grew slightly with the current evidence trails.

Review covered 1,350 rules from the four importers in the [template guide](../../docs/RULES.md#registry-generated-text). Match the old generated form before rewriting a field. Preserve npm notices, NuGet message suffixes, authored additions, reviewer lists and source titles. The npm, NuGet and Packagist sole-publisher notes had three, two and three variants respectively. Across the registry every rule already had exactly one of deadline or noDeadline and one of replacements or noSuccessor. Preserve the recorded absence reasons, URLs and check days. Shared constructors keep those shapes consistent in drafts.

Of these rules, 1,143 changed and two needed no edit. The blocked lists identify 108 rules without a passing offline replay. The retainedConfidence lists identify 96 older NuGet reviews and one npm precision disagreement where replacing the trail changed public confidence. Keep these records intact. No new source or version claim was added. The 15 groups with matching PURL, VERS and event all have distinct subjects or evidence. No historical ID was retired or needs a new alias.

Install each release tarball in a separate clean consumer. At 2026-12-19, compare ordered IDs and all case calls to check(), excluding refreshed review and source access dates. Compare sourcesOf() titles, summaries and sole-publisher notes with the candidate data. Check the Node.js, Python and Deno legacy identities. The verdict canary against the candidate base also returned no changes.

For the paired audit, use the same 97 IDs per importer from [the published sample](../precision/2026-12-19.json). Run verifyRegistry on both installed datasets with a single response cache per URL, including failed requests. All 388 classifications matched individually. Precision uses the full denominator, including unverified requests. The published sample records an earlier observation and is separate from the paired measurement.
