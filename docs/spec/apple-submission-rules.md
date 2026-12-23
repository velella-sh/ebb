---
title: Apple submission minimums
description: Xcode and SDK minimums for App Store Connect uploads by app platform.
layout: doc
permalink: /spec/apple-submission-rules/
---

`check()` and `ebb timeline` report when App Store Connect stops accepting uploads built with an older SDK. The data comes from [Apple's upcoming requirements](https://developer.apple.com/support/upcoming-requirements/). The payload is the [lifecycle consequences](https://velella.sh/ebb/spec/lifecycle-consequences/) document; no field is added to it.

| Subject | Version |
| --- | --- |
| `pkg:generic/ios-sdk`, `ipados-sdk`, `tvos-sdk`, `visionos-sdk`, `watchos-sdk` | the SDK the app is built with |
| `pkg:generic/xcode` | the Xcode the app is built with |

- A dated minimum is two milestones: `creation-block` for `create` (a new upload) and `update-block` for `update`, both with scope `package`. Apple states one date for uploads, so both carry it.
- No `use` or `invoke` operation is reported. The minimum does not affect installed apps or devices and is not a deployment target.
- The requirement is joint: query Xcode and the SDK, and both must pass. The SDKs are alternatives: only the one for the app's platform applies.
- A platform the notice does not name, such as macOS, has no rule. No match means unknown, not accepted.
- A new minimum or wording Ebb cannot read is listed as unresolved in coverage and promoted by nothing.
- When Apple moves a date, the rule carries the new one and keeps the earlier claim in `x-apple-submission.superseded`. An older data snapshot keeps answering with the date it had.

[Coverage](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/apple-submission-rules.json) lists the verified platforms and unresolved notices. The `apple-submission-rules-7` acceptance key checks the packed candidate with `check()` and `ebb timeline`.
