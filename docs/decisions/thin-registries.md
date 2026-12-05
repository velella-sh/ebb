---
title: Scope of the thin registries
description: The vendor policies, starting counts and boundaries for the ten smallest registries.
layout: doc
permalink: /decisions/thin-registries/
---

# Scope of the thin registries

The starting point is commit `3a48ff6`. The table counts rules and distinct PURLs in each registry that held eight rules or fewer on 2026-12-05. Each named registry has a public npm data subpath. No new registry is needed for this work.

| Registry | Rules | PURLs | Decision | Scope and remaining work | Vendor evidence | Accessed |
| --- | ---: | ---: | --- | --- | --- | --- |
| `osv` | 2 | 2 | complete | Keep advisory links for packages selected by the OSV importer. Both current entries link to an existing lifecycle rule. Add explicit cases for those joins. | [OSV schema](https://ossf.github.io/osv-schema/) | 2026-12-05 |
| `scala` | 3 | 2 | complete | Add documented ends for replaced Scala Next lines. Scala 2.12 and 2.13 have no announced end. Scala 3.3 LTS has a month-only end in September 2027, and Scala 3.9 LTS has no stated end. sbt 0.13 is already covered. The sbt timeline records releases for older lines and does not give their precise ends. It does not give a planned end date for 1.x. | [Scala development guarantees](https://www.scala-lang.org/development/), [Scala releases](https://www.scala-lang.org/download/all.html), [sbt release timeline](https://www.scala-sbt.org/download/#release-timeline) | 2026-12-05 |
| `swift` | 3 | 2 | complete | Cover App Store submission requirements. The Xcode 26 and iOS 13 minimums already have rules. Separate the iOS SDK 26 build requirement from the iOS 13 deployment target, and review historical SDK 17 and 18 submission minima. A separate SDK PURL keeps those requirements distinct. | [Apple upcoming requirements](https://developer.apple.com/support/upcoming-requirements/), [April 2026 SDK requirement](https://developer.apple.com/news/?id=ueeok6yw) | 2026-12-05 |
| `cpp` | 5 | 4 | complete | Limit scope to CMake compatibility levels, generators and built-in modules. Review versioned release notes for CMake 4.2 Visual Studio 2015 deprecation, 4.5 removal, and the 4.2 FindwxWidgets result-variable change. Keep behavior changes under policies separate from removals. | [CMake policy index](https://cmake.org/cmake/help/latest/manual/cmake-policies.7.html), [4.2 release notes](https://cmake.org/cmake/help/v4.2/release/4.2.html), [4.5 release notes](https://cmake.org/cmake/help/v4.5/release/4.5.html) | 2026-12-05 |
| `ci-images` | 5 | 3 | complete | Keep Azure Pipelines images here. The current Microsoft page identifies the five Azure retirements already modeled, including the scheduled Ubuntu 22.04 date. Put GitHub-hosted labels in `github-actions`, as required by [#1571](https://github.com/velella-sh/ebb/issues/1571) and the GitHub Actions coverage epic. An image label can have different dates in GitHub and Azure. | [Microsoft-hosted agents](https://learn.microsoft.com/en-us/azure/devops/pipelines/agents/hosted?view=azure-devops), [GitHub runner images](https://github.com/actions/runner-images#image-deprecation-policy) | 2026-12-05 |
| `elixir` | 5 | 3 | complete | Follow the last-five-minors Elixir security policy and the last-three-majors OTP policy. Check each predecessor against the applicable release milestone. Keep the existing Hex rule; package additions belong elsewhere. | [Elixir compatibility and deprecations](https://hexdocs.pm/elixir/compatibility-and-deprecations.html), [Erlang/OTP security policy](https://github.com/erlang/otp/security/policy) | 2026-12-05 |
| `android` | 6 | 2 | complete | Cover Google Play submissions and discovery separately. Add the August 2026 submission threshold of API 36 for default new apps and updates. Wear OS, Automotive, TV and XR exceptions need their own identities or scope. The Billing Library table lists major versions 5 through 9, which are already present. Android OS version support is outside this scope. | [Target API requirement](https://developer.android.com/google/play/requirements/target-sdk), [Billing Library deprecation](https://developer.android.com/google/play/billing/deprecation-faq) | 2026-12-05 |
| `rust` | 6 | 5 | complete | The release team published 1.100.1 on 2026-11-27. The existing stable-line range ends at 1.100.0. The security policy supports the latest stable release, so a separate exact patch rule can record the 1.100.0 transition. Existing RustSec crate evidence stays in place. | [Rust release model](https://doc.rust-lang.org/book/appendix-07-nightly-rust.html), [Rust security policy](https://www.rust-lang.org/policies/security), [Rust 1.100.1 release](https://blog.rust-lang.org/2026/11/27/Rust-1.100.1/) | 2026-12-05 |
| `shell` | 7 | 1 | complete | Add PowerShell 7.6 LTS with its 2028-11-14 end from the support guide. The same guide distinguishes the 6.0, 6.1 and 6.2 deadlines, which the current rule groups. The preview has no supported end date. Windows PowerShell follows the Windows component lifecycle. | [PowerShell support lifecycle](https://learn.microsoft.com/en-us/powershell/scripting/install/powershell-support-lifecycle) | 2026-12-05 |
| `deno` | 8 | 2 | complete | Deno's published table lists 2.1, 2.2, 2.5 and 2.9 LTS, already covered. Deno 2.9 LTS starts at 2.9.3. Bun remains in this registry. The Bun project sources reviewed do not state a latest-release-only maintenance policy. | [Deno stability and releases](https://docs.deno.com/runtime/fundamentals/stability_and_releases/), [Bun roadmap](https://bun.sh/docs/project/roadmap), [Bun releases](https://github.com/oven-sh/bun/releases) | 2026-12-05 |

## Existing cross-registry pairs

The OSV entries intentionally share a PURL and VERS range with the linked lifecycle rule. The advisory IDs are used by the OSV importer, and the package checks already report both rule IDs. Removing either entry would change the result. The inventory also finds four EKS PURL/range pairs shared by the Kubernetes and Terraform registries. Those pairs predate this audit and fall outside these ten registries.

The duplicate guard records those existing conflicts and rejects any newly introduced cross-registry pairs. A strict zero-duplicate gate still requires agreement on the OSV joins and the EKS rules. Public ecosystem export names and rule IDs stay stable.

## Release-line evidence awaiting registry rules

The Scala, Elixir, OTP and PowerShell inventories in `tools/coverage/thin-registries/` use the weekly gap builder's existing input format. The review test runs those inventories explicitly. The active directory is `tools/coverage/expected/`. Move these inventories there once the corresponding rules pass the coverage check. The weekly completeness report reads the active directory only.

The Scala project limits non-LTS patches to the next minor release. The registry records distinct dates for Scala 3.0 through 3.2 using the next stable release's GitHub publication date. Scala 3.6's first listed stable release is 3.6.2. The project reports Scala 2.11's end by year, so its registry rule carries the end-of-life finding with no exact day. [Scala policy](https://www.scala-lang.org/development/) · [3.1.0](https://github.com/scala/scala3/releases/tag/3.1.0) · [3.2.0](https://github.com/scala/scala3/releases/tag/3.2.0) · [3.3.0](https://github.com/scala/scala3/releases/tag/3.3.0)

The Elixir and OTP inventories start at 1.14 and OTP 23 respectively, where the release transition evidence for these candidates was reviewed. The historical release policy and dates for older series need a separate source comparison before adding them. Supported lines under a rolling policy have no recorded future end.

PowerShell uses Microsoft's PowerShell support guide dates, which match the existing 7.x rules. The Microsoft product lifecycle registry displays several retirement dates one day later; the inventory follows the same guide as Ebb's existing rules and preserves the vendor-specific date distinction for review. The 6.x rule now records the separate support dates for 6.0, 6.1 and 6.2. PowerShell 7.6 remains supported through November 14, 2028 in the support guide. Its recorded end enters the scheduled-rule window in November 2027. [Archived Microsoft support guide](https://raw.githubusercontent.com/MicrosoftDocs/PowerShell-Docs/0c1f3090b1f33a1bfb99510ffbfa2b724f4911d8/reference/docs-conceptual/install/PowerShell-Support-Lifecycle.md)

## Proven boundaries for candidate rules

The changes below still need verified archive captures and the new evidence fields before they become registry rules.

| Component | Affected boundary | Effective date | Source |
| --- | --- | --- | --- |
| App Store Xcode and iOS SDK | Xcode below 15 and the iOS SDK below 17 for submissions | 2024-04-29 | [Apple April 2024 upload requirement](https://developer.apple.com/news/?id=fxu2qp7b) |
| App Store Xcode and iOS SDK | Xcode below 16 and the iOS SDK below 18 for submissions | 2025-04-24 | [Apple April 2025 upload requirement](https://developer.apple.com/news/?id=9s0rgdy9) |
| App Store Xcode and iOS SDK | Xcode below 26 and the iOS SDK below 26 for submissions | 2026-04-28 | [Apple April 2026 SDK requirement](https://developer.apple.com/news/?id=ueeok6yw) |
| Google Play default submission | New apps and updates targeting API 35 or lower. Special form factors have separate thresholds. | 2026-08-31 | [Google Play target API policy](https://developer.android.com/google/play/requirements/target-sdk) |
| Google Play default discovery | Existing apps targeting API 34 or lower when a new user runs a newer Android version. This has an existing rule. | 2026-08-31 | [Google Play target API policy](https://developer.android.com/google/play/requirements/target-sdk) |
| Rust stable toolchain | Stable 1.100.0 superseded by 1.100.1 under the current-release support rule. An exact patch rule keeps the existing 1.99 range intact. | 2026-11-27 | [Rust security policy](https://rust-lang.org/policies/security/), [1.100.1 announcement](https://blog.rust-lang.org/2026/11/27/Rust-1.100.1/) |
| CMake Visual Studio 14 2015 generator | Deprecated starting at CMake 4.2.0 | 2025-11-19 | [4.2 release notes](https://cmake.org/cmake/help/v4.2/release/4.2.html), [4.2.0 release](https://github.com/Kitware/CMake/releases/tag/v4.2.0) |
| CMake Visual Studio 14 2015 generator | Removed starting at CMake 4.5.0 | 2026-11-12 | [4.5 release notes](https://cmake.org/cmake/help/v4.5/release/4.5.html), [4.5.0 release](https://github.com/Kitware/CMake/releases/tag/v4.5.0) |
| CMake FindwxWidgets | The `wxWidgets_USE_FILE` result variable is deprecated starting at CMake 4.2.0. The whole module remains available. | 2025-11-19 | [4.2 release notes](https://cmake.org/cmake/help/v4.2/release/4.2.html), [4.2.0 release](https://github.com/Kitware/CMake/releases/tag/v4.2.0) |

When adding an Apple rule, separate submission capability from deployment support and retain distinct observed dates for requirements that supersede one another. When adding a CMake rule, constrain it to the release version, generator or result variable named by the source. A source-shaped case for a deprecated module variable must not report that its module is removed.
