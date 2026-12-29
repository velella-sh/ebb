# 0015 — A line with no end date is judged by what the vendor says about it

Status: accepted

## Problem

Many vendors publish a support policy and no end date per line. `check()` answers `ok` for a known component when no rule matches, so Julia 1.9 and Unity 2022.3 read as healthy only because no date exists.

## Options

| Option | Statuses and rule events | Offing |
| --- | --- | --- |
| Derive a verdict from a stated supported-versions list | Existing values. It is only sound when the list is exclusive: a list of maintained lines does not say the others are unmaintained. | Reports the line like any other verdict. |
| A new status for "outside the stated support" | Adds a status that every consumer must handle. It would cover both an explicit exclusion and silence. | Needs a change before it can read the answer. |
| Leave the answer unknown | `no-data`, with a `reason`. No event. | Shows the line as unknown and cannot report it as old. |

## Decision

The vendor's wording picks the answer. No new status and no new rule event.

| The vendor says | Answer for the line |
| --- | --- |
| Only the named lines are supported | `unsupported`, from an `end-of-support` rule with no `deadline` |
| The line is not recommended and gets no further release | `deprecated`, from a `deprecated` rule with no `deadline` |
| The line is supported, maintained or suitable for use | `ok` |
| Nothing about the line | `no-data` with `reason: "support-not-stated"` |

The last row applies to a component whose vendor support statement Ebb records: the lines it names, the source and the day it was read. Components without a recorded statement keep their current behaviour. A component listed below with no statement and no rule stays `no-data`.

A list that names maintained lines without excluding the rest, a description of the release cycle and a minimum support window are not statements that a line ended.

## Products

Wording read on 2026-12-29 for WordPress, Julia, GHC and R. Zig, Unreal Engine and Unity rest on [the 2026-12-28 check](../offing-needs-lifecycle-gaps.md).

| Product | Source wording | Verdict |
| --- | --- | --- |
| WordPress | "The only current officially supported version is the last major release of WordPress." ([Supported Versions](https://wordpress.org/documentation/article/supported-versions/)) | `unsupported` for every line from 4.7 up to the last major release, `ok` for the last major release. 4.1–4.6 keeps its `end-of-life` rule. |
| Magento Open Source | The Adobe Commerce lifecycle policy says it "does not apply to Magento Open Source" ([policy](https://www.adobe.com/content/dam/cc/en/legal/terms/enterprise/pdfs/Adobe-Commerce-Software-Lifecycle-Policy.pdf), read 2026-12-29) | No verdict: unknown for every line without a rule. 2.3 keeps its rule. |
| GHC | 9.4 and 9.2 are "Not recommended for use" with no next release; 9.6 to 9.14 are "Suitable for use" ([GHC Status](https://gitlab.haskell.org/ghc/ghc/-/wikis/GHC-Status)) | `deprecated` for 9.4 and 9.2, `ok` for 9.6 to 9.14, unknown for 9.0 and older. |
| Julia | 1.13 is stable and 1.10 is LTS, with nothing about other lines ([Supported Julia versions](https://julialang.org/downloads/support/)) | No new verdict. `ok` for 1.13 and 1.10, unknown for other lines. 1.6 keeps its rule. |
| R | A final patch of the previous series is intended shortly before the next x.y.0 ([developer.r-project.org](https://developer.r-project.org/)) | No verdict: unknown for every line. |
| Zig | No support policy | No verdict: unknown for every line. |
| Unreal Engine | No support policy | No verdict: unknown for every line. |
| Unity | Dates for 6.0 and 6.3 LTS and for 2021.3, and "2020.3 will reach the end of support in May 2023" ([2020.3.47f1 release notes](https://unity.com/releases/editor/whats-new/2020.3.47f1)) | `unsupported` for 2020.3 since May 2023. 6.0, 6.3 and 2021.3 keep their rules. Unknown for other lines. |

## Consequences

- GHC, R, Zig, Julia, Unity, Unreal Engine, WordPress and Magento Open Source have recorded statements in `src/support-statement.ts`, and `check()` reads them. They are not registry fields, because released readers reject a registry with an unknown field.
- A release newer than the named lines answers `no-data` until the statement is read again.
- The WordPress range moves with each major release, so its rule and statement need an update then.
- `reason` gains a value. The result schema and type change with the implementation.
- Offing needs no new status. It must show `no-data` as unknown, never as supported. For velella-sh/offing#1733, #1738 and #1746, an unknown line is not reported as old.
