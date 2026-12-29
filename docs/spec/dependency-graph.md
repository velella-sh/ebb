---
title: Release line dependency graph
description: The block format for looking up direct registry dependencies by release line.
layout: doc
permalink: /spec/dependency-graph/
---

The dependency graph is a companion to the [line index](line-index.md). It stores the direct requirements collected for the crawl's selected version of each release line. A query uses a canonical versionless package URL and the line identifier, such as `pkg:npm/example` and `2` or `0.4`. The result includes the selected release version. Dependency targets and version constraints are the registry's declarations, which can refer to packages outside the crawl.

## Layout

All integers are unsigned big-endian.

| Offset | Bytes | Contents |
| --- | --- | --- |
| 0 | 4 | ASCII `EBDG` |
| 4 | 1 | Major version, 1 |
| 5 | 1 | Minor version, 1 for blocks with historical release catalogs |
| 6 | 2 | Reserved, zero |
| 8 | 4 | Compressed directory length |
| 12 | 4 | Total file length |
| 16 | variable | Compressed directory, followed by consecutive compressed blocks |

The directory and each block are independent RFC 1950 zlib streams containing UTF-8 JSON. The directory is an object containing a `blocks` array. Each entry is `[firstKey, compressedLength, rawLength]` in file order. A block offset is 16 plus the compressed directory length and the sum of the compressed lengths of preceding blocks.

Each block is an array of `[key, version, requirements]` entries. Form the key by joining the package URL and line with one ASCII tab. Directory keys and block keys are strictly increasing in ASCII byte order. A block starts with its directory key, and all its keys sort before the next block's first key. The version must belong to the key's line under the [line index definition](line-index.md#blocks).

Requirements have three shapes.

| Package URL type | Requirements |
| --- | --- |
| `npm`, `cargo`, `gem`, `composer` | Object mapping registry dependency names to constraint strings |
| `pypi` | Array of registry requirement strings, including any extras and markers |
| `nuget` | Object mapping target frameworks to dependency-name/constraint objects. The empty framework key applies to ungrouped requirements. |

An empty object or array records a release with a known empty set of direct requirements. An absent key means the input crawl did not supply requirements for that line. Crawls that normalize to the same package and line use the newest check date with requirements. Equal check dates use the lexicographically larger serialized record after recursively sorting requirement object keys.

## Historical releases

The signed `ebb-dependency-history-<version>.idx` asset uses minor version 1. It can append a catalog to each line entry. The catalog is an array of
`{ version, published, requirements, omissions?, cargo? }` objects. `published` is the release's UTC
calendar day, or null when the registry supplied no date. Requirements are a name-to-range
object for npm and crates.io, an array of requirement strings for PyPI, or null when the crawl
did not collect that release's metadata. A catalog too large to fit one block with its line keeps
first drops the `cargo` members. If it is still too large, it keeps
every version and date, with null requirements and no omissions. An omission is a pair of declaration text and a
reason.

A crates.io release whose dependencies depend on the requested features also has
`cargo: { features, dependencies }`. `features` maps the features that can change the dependencies
to their members. Each dependency is
`[name, range, alias, optional, target, defaultFeatures, features]`. A reader that applies features
uses `cargo` in place of `requirements` and `omissions`. Older readers ignore it. Yanked releases in the crawl are excluded from the catalog. Catalogs remain attached
to their package, including when a release's own line had no direct requirements to index.

`graph.releases(purl)` collects the catalogs for the package. Graphs with minor version 0 have
no catalogs and do not expose this method. Existing line lookups continue to read the first three entry fields. See
[dependency trees at a date](tree-at-date.md) for selection and diagnostic rules.

## Lookup and validation

Read the header and directory, then binary search for the last directory key at or below the lookup key. Read and inflate just that block. Return its matching entry, or `null` for an absent key. An empty graph has an empty directory and no blocks. The writer targets 32 KiB of uncompressed data per block for the release line graph and 256 KiB for the historical graph, and a single large record may occupy a block by itself.

| Part | Compressed limit | Uncompressed limit |
| --- | --- | --- |
| Release line graph file | 64 MiB total | |
| Historical graph file | 256 MiB total | |
| Directory | 1 MiB | 4 MiB |
| Block | 1 MiB | 4 MiB |

Reject invalid magic, unsupported major versions, set reserved bytes, wrong total length, short reads, out-of-bounds ranges, and streams exceeding the limits. Validate all block ranges before reading any block. During decompression enforce the uncompressed limit, the declared block length, UTF-8 and JSON validity, and the ordering and shape of entries in the selected block. Unread blocks remain unchecked until selected. A new minor version may add object members or trailing tuple elements. Other changes require a new major version.

The [conformance vectors](https://github.com/velella-sh/ebb/blob/main/tests/conformance/dependency-graph/vectors.json) cover successful lookups, corrupt streams and truncated input.

## Using the graph

The data release signs `ebb-dependencies-<version>.idx` with its [data release identity](../data-releases.md). Verify the accompanying Sigstore bundle before opening the graph. The library validates structure and reads byte ranges through the caller-supplied source.

For a verified Blob in a browser:

```ts
import { openDependencyGraph } from "@velella/ebb/browser";

export async function dependenciesOf(blob: Blob) {
  const graph = await openDependencyGraph({
    size: blob.size,
    async read(offset, length) {
      return new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer());
    },
  });
  return graph.lookup("pkg:npm/example", "2");
}
```

In Node.js, pass the same interface backed by positional reads on a local file.

## Measurements

The six-ecosystem crawl produced a 15.6 MB graph for 99,893 packages and 734,978 release lines. The Node.js timings were recorded on a machine also running the project test suite.

The [benchmark report](https://github.com/velella-sh/ebb/blob/main/metrics/dependency-graph/benchmark.json) records the total size, size per ecosystem, and measured lookup times. Run `npm run bench:dependency-graph` to repeat the measurement on the pinned registry crawl. An optional directory argument caches the six crawl artifacts so subsequent runs work offline.
