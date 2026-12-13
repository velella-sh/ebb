# Published data bundles

Byte-for-byte copies of the signed lifecycle data bundles that Ebb published from 0.2.0 onward, and their detached Sigstore signatures. Do not edit them: the signatures only verify the original bytes.

| Release | Format | Needs Ebb | Notes |
| --- | --- | --- | --- |
| `data-v2026.11.11` | `ebb.data-bundle.v1` | 0.1.0 | Oldest supported bundle. No `provenance.method`, no `infrastructure` registry. |
| `data-v2026.12.03` | `ebb.data-bundle.v2` | 0.2.1 | Current provenance shape, no `infrastructure` registry. |
| `data-v2026.12.04` | `ebb.data-bundle.v2` | 0.2.1 | Current provenance shape, no `infrastructure` registry. |

The `.json.gz` files are the release assets `ebb-data-<version>.json` compressed with `gzip -9n`; the signatures cover the uncompressed bytes, which `expected.json` records as `publishedSha256`. `expected.json` holds the verdicts each bundle must replay.
