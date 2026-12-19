# Registry layout acceptance for 0.2.7

The baseline is the main commit after 0.2.6 in [layout.json](layout.json). Its source sizes are in bytes. The shard inventory records the migration of seven ecosystems into 37 files. The largest measured shard is 806,512 bytes.

Two fresh consumers installed separate release tarballs from that commit and the migration. All 28 subpaths returned the same export names, ordered IDs and complete documents (3,064 rules). All 4,516 calls to the installed root check function returned equal results at the fixed date in the report. The hashes are SHA-256 of JSON.stringify output. The verdict input includes the PURL and version from each case in file order.

To replay on the migration commit, run from a clean checkout with npm dependencies installed. Run the same probe against the baseline tarball by substituting its path during installation. Later rule changes require a new baseline.

```sh
npm run build
consumer=$(mktemp -d)
npm run pack:release -- "$consumer"
(cd "$consumer" && npm install --no-audit --no-fund --ignore-scripts ./*.tgz)
cp tests/fixtures/registry-layout.mjs "$consumer/"
node "$consumer/registry-layout.mjs"
```
