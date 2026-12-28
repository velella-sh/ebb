---
title: Line index
description: The binary format that carries every release line state in one offline file.
layout: doc
permalink: /spec/line-index/
---

The line index holds the [release line states](line-states.md) of many packages in one file. A reader opens it from bytes, answers without a network, and inflates only the block that holds the package asked for. The [shared vectors](https://github.com/velella-sh/ebb/blob/main/tests/conformance/line-index/vectors.json) hold valid files with their answers and invalid files that a reader must reject.

## Layout

All integers are unsigned and big-endian.

| Offset   | Bytes | Content                                     |
| -------- | ----- | ------------------------------------------- |
| 0        | 4     | The ASCII letters `EBLI`.                   |
| 4        | 1     | Major version, `1`.                         |
| 5        | 1     | Minor version, `0`.                         |
| 6        | 2     | Zero.                                       |
| 8        | 4     | `D`, the length of the compressed directory |
| 12       | 4     | `F`, the length of the whole file.          |
| 16       | `D`   | The directory.                              |
| 16 + `D` |       | The blocks, one after another.              |

The directory and each block are one zlib stream (RFC 1950, `deflate` data with an Adler-32 checksum) of UTF-8 JSON.

## Directory

```json
{
  "sources": { "npm": { "url": "https://www.npmjs.com/package/{name}/v/{version}", "observed": "2027-01-05" } },
  "blocks": [["pkg:npm/%40demo/a", 1532, 32801]]
}
```

- `sources` has one entry per package URL type in the file: the registry page template and the observation day of every state of that type.
- `blocks` lists, in file order, the first key of each block, its compressed length and its uncompressed length. First keys are strictly ascending.

## Blocks

A block is an object whose keys are versionless package URLs in canonical form, in ascending byte order across the whole file. Keys are ASCII. A value is an array: the page name, then one entry per release line.

```json
{ "pkg:npm/%40demo/a": ["", [2, 18262, "3.1.0"], [0, 2538, "4.0.1"]] }
```

| Element | Meaning                                                                                            |
| ------- | -------------------------------------------------------------------------------------------------- |
| 0       | The state: `0` active, `1` quiet, `2` superseded.                                                  |
| 1       | The line date in days since the line date of the entry before it, or since 1970-01-01 in the first. |
| 2       | The newest release of the line.                                                                    |

The release line of an entry is that of its version: match `^v?([0-9]+)(\.([0-9]+))?`, then take the first number, or `0.` and the second number (`0` when there is none) when the first is `0`. A version that does not match, or a date before 1970-01-01 or after 9999-12-31, makes the file invalid.

The page URL is the template with `{name}` and then `{version}` replaced. The name is the page name, or, when it is empty, the package URL after `pkg:<type>/` with its percent-encoding decoded.

## Lookup

A lookup takes a versionless package URL in canonical form and matches it byte for byte. Search the directory for the last block whose first key is not above the URL, inflate that block and read the key. A package that is absent has no states. A type that is absent from `sources` was not covered.

## Limits and rejection

| Part      | Compressed | Uncompressed |
| --------- | ---------- | ------------ |
| File      | 64 MiB     |              |
| Directory | 1 MiB      | 4 MiB        |
| Block     | 1 MiB      | 4 MiB        |

A reader rejects a file, and gives no answer from it, when:

- the letters, the major version or the zero bytes differ;
- `F` differs from the number of bytes, or `D` or a block length reaches past `F`;
- the block lengths do not add up to the bytes after the directory;
- a declared length is above its limit;
- the directory or the block it needs does not inflate, inflates to another length or is not JSON of the shape above;
- the first keys are not strictly ascending, or a block does not start with its first key.

Check every length against the limits before inflating, and stop inflating when the output passes the declared length.

## Versioning

A new minor version only adds object members, or elements after the ones listed, and a reader ignores what it does not know. Any other change raises the major version.

## Dependency blocks

The [dependency graph](dependency-graph.md) is a companion file for reading the direct requirements of one release line. Each file has its own directory, version, and signature.

## Size and lookup time

On the crawl of 99,674 packages and 732,176 release lines observed on 2026-12-27, the file is 3.5 MB (35 bytes per package). Adding the dependencies of every line would make it 14.5 MB. A lookup takes about 0.2 ms in Node.js, Chromium, Go and Python on an Apple silicon laptop, and opening the file under 3 ms. The [measurements](https://github.com/velella-sh/ebb/blob/main/metrics/line-index/benchmark.json) record the inputs and versions; `npm run bench:line-index` repeats them.

## Integrity

The data release signs the file with the same Sigstore identity as the data bundle. Readers check structure, not the signature: verify the file before you open it.
