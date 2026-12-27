---
title: Status words
description: The one set of status words that Ebb readers report, and how earlier values map onto it.
layout: doc
permalink: /spec/status-words/
---

The TypeScript package, the Python reader and the Go reader report the same word for the same component and version.

| Word | Meaning | [Coverage outcome](https://velella.sh/ebb/spec/matching/#elf-match-07) |
| --- | --- | --- |
| `end-of-life` | A matching rule reports end of life. | `affected` |
| `removed` | A matching rule reports removal. | `affected` |
| `unsupported` | A matching rule reports the end of support. | `affected` |
| `deprecated` | A matching rule reports deprecation. | `affected` |
| `scheduled` | A matching rule reports an announced or phase boundary. | `affected` |
| `ok` | Ebb has rules for the component and none matches the version. | `not-affected` |
| `no-data` | Ebb has no rules for the component, or the version is older than every finished release line. This is not evidence of support. | `no-data` |

The most serious matching event decides the word, in the [event order](https://velella.sh/ebb/result-model/#status-contract) of the table above. While extended support applies, an end of life reads as `unsupported`. The TypeScript package also reports `version-dependent` when no version is given. The Python and Go readers require a version. An invalid version or date is an error, not a status.

## Where the words appear

| Reader | Field |
| --- | --- |
| TypeScript package, CLI and MCP server | `status` |
| Python reader | `Result.verdict` |
| Go reader | `Result.Verdict` |

## Earlier values

| Source | Earlier value | Word |
| --- | --- | --- |
| Python `status` | `affected` | The word of the most serious matching `event`. |
| Python `status` | `no-match` | `ok`, or `no-data` when the version is older than every finished line. |
| Python `status` | `unknown` | `no-data` |
| Python `status` | `invalid-version` | No word. `verdict` is `None`. |
| Go `Status` | `affected` | The word of the most serious matching `Event`. |
| Go `Status` | `not-affected` | `ok`, or `no-data` when the version is older than every finished line. |
| Go `Status` | `unknown` | `no-data` |
| Static API line `status` | `ended` | The word of the line's `event`. |
| Static API line `status` | `ending` | `scheduled` |
| Static API line `status` | `no-known-end` | `ok` |

The registry `event` values map to words as follows. `end-of-life` and `removed` keep their names. `end-of-support` reads as `unsupported`. `scheduled-end-of-life`, `end-of-active-support` and `end-of-extended-support` read as `scheduled`.

## What changes, and when

No existing value changes meaning now.

- The Python and Go readers add the new field beside `status`. The old field and its values are **deprecated**. They stay for the next release of each reader and are removed in the release after it. That removal is a breaking change.
- The static API keeps `ended`, `ending` and `no-known-end`. They describe a release line by date rather than one version, so the table above is the way to read them as status words. Any change to them needs its own notice one release ahead.
- The [conformance adapter protocol](https://velella.sh/ebb/conformance/) keeps its `affected`, `no-match` and `unknown` values. They are the wire format of the test vectors, not a reader's answer.
