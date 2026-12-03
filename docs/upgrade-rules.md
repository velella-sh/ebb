---
title: Build tool compatibility and removed APIs
description: Check Android and Gradle upgrades, and identify deprecated or removed runtime APIs.
layout: doc
permalink: /upgrade-rules/
---

Ebb publishes the [build tool table](https://velella.sh/ebb/api/v1/compat/build-tools.json) as
[`ebb.compat.v1`](/formats/compat.v1/). The npm package includes the same file at
`@velella/ebb/registry/tables/build-tools.compat.json`. Use `@velella/ebb/compat`
to query it offline.

## Android Gradle Plugin minimum versions

AGP rows cover stable release lines. Check the Gradle wrapper version and the JDK
that runs Gradle against AGP's minimums, then check whether that JDK can run the
chosen Gradle version.

| AGP | Minimum Gradle | Minimum JDK |
| --- | --- | --- |
| [7.0](https://developer.android.com/build/releases/agp-7-0-0-release-notes#compatibility) | 7.0.2 | 11 |
| [7.1](https://developer.android.com/build/releases/agp-7-1-0-release-notes#compatibility) | 7.2 | 11 |
| [7.2](https://developer.android.com/build/releases/agp-7-2-0-release-notes#compatibility) | 7.3.3 | 11 |
| [7.3](https://developer.android.com/build/releases/agp-7-3-0-release-notes#compatibility) | 7.4 | 11 |
| [7.4](https://developer.android.com/build/releases/agp-7-4-0-release-notes#compatibility) | 7.5 | 11 |
| [8.0](https://developer.android.com/build/releases/agp-8-0-0-release-notes#compatibility) | 8.0 | 17 |
| [8.1](https://developer.android.com/build/releases/agp-8-1-0-release-notes#compatibility) | 8.0 | 17 |
| [8.2](https://developer.android.com/build/releases/agp-8-2-0-release-notes#compatibility) | 8.2 | 17 |
| [8.3](https://developer.android.com/build/releases/agp-8-3-0-release-notes#compatibility) | 8.4 | 17 |
| [8.4](https://developer.android.com/build/releases/agp-8-4-0-release-notes#compatibility) | 8.6 | 17 |
| [8.5](https://developer.android.com/build/releases/agp-8-5-0-release-notes#compatibility) | 8.7 | 17 |
| [8.6](https://developer.android.com/build/releases/agp-8-6-0-release-notes#compatibility) | 8.7 | 17 |
| [8.7](https://developer.android.com/build/releases/agp-8-7-0-release-notes#compatibility) | 8.9 | 17 |
| [8.8](https://developer.android.com/build/releases/agp-8-8-0-release-notes#compatibility) | 8.10.2 | 17 |
| [8.9](https://developer.android.com/build/releases/agp-8-9-0-release-notes#compatibility) | 8.11.1 | 17 |
| [8.10](https://developer.android.com/build/releases/agp-8-10-0-release-notes#compatibility) | 8.11.1 | 17 |
| [8.11](https://developer.android.com/build/releases/agp-8-11-0-release-notes#compatibility) | 8.13 | 17 |
| [8.12](https://developer.android.com/build/releases/agp-8-12-0-release-notes#compatibility) | 8.13 | 17 |
| [8.13](https://developer.android.com/build/releases/agp-8-13-0-release-notes#compatibility) | 8.13 | 17 |
| [9.0](https://developer.android.com/build/releases/agp-9-0-0-release-notes#compatibility) | 9.1.0 | 17 |
| [9.1](https://developer.android.com/build/releases/agp-9-1-0-release-notes#compatibility) | 9.3.1 | 17 |
| [9.2](https://developer.android.com/build/releases/agp-9-2-0-release-notes#compatibility) | 9.4.1 | 17 |
| [9.3](https://developer.android.com/build/releases/agp-9-3-0-release-notes#compatibility) | 9.5.0 | 17 |
| [9.4](https://developer.android.com/build/releases/agp-9-4-0-release-notes#compatibility) | 9.6.0 | 17 |
| [9.5](https://developer.android.com/build/releases/agp-9-5-0-release-notes#compatibility) | 9.6.0 | 17 |

The AGP 7.0 row follows the release notes, which list Gradle 7.0.2. The
[general AGP matrix](https://developer.android.com/build/releases/about-agp#updating-gradle)
lists 7.0.

## JDK versions that run Gradle

Use the JDK feature version when querying, for example `8` for `1.8.0_442`.
The [Gradle compatibility matrix](https://docs.gradle.org/current/userguide/compatibility.html#java_runtime)
publishes separate toolchain requirements for compiling and testing.

| JDK | First Gradle release | Last Gradle release line |
| --- | --- | --- |
| 8 | 2.0 | 8.14.x |
| 9 | 4.3 | 8.14.x |
| 10 | 4.7 | 8.14.x |
| 11 | 5.0 | 8.14.x |
| 12 | 5.4 | 8.14.x |
| 13 | 6.0 | 8.14.x |
| 14 | 6.3 | 8.14.x |
| 15 | 6.7 | 8.14.x |
| 16 | 7.0 | 8.14.x |
| 17 | 7.3 | Open in the matrix |
| 18 | 7.5 | Open in the matrix |
| 19 | 7.6 | Open in the matrix |
| 20 | 8.3 | Open in the matrix |
| 21 | 8.5 | Open in the matrix |
| 22 | 8.8 | Open in the matrix |
| 23 | 8.10 | Open in the matrix |
| 24 | 8.14 | Open in the matrix |
| 25 | 9.1.0 | Open in the matrix |
| 26 | 9.4.0 | Open in the matrix |
| 27 | 9.8.0 | Open in the matrix |

## Kotlin Gradle plugin support windows

The [Kotlin compatibility tables](https://kotlinlang.org/docs/gradle-configure-project.html#apply-the-plugin)
publish version windows for both Gradle and AGP. Outside a documented window,
the combination may still work with warnings or feature limitations. For KGP
2.0.20–2.0.21 and 2.1.0–2.1.10, Kotlin Multiplatform can warn about `withJava()`
on Gradle 8.7 or later.

| Kotlin Gradle plugin | Gradle | AGP |
| --- | --- | --- |
| 2.5.0 | 8.14–9.8.1 | 8.8.2–9.4.1 |
| 2.4.20–2.4.21 | 7.6.3–9.7.0 | 8.5.2–9.3.1 |
| 2.4.0–2.4.10 | 7.6.3–9.5.0 | 8.5.2–9.1.0 |
| 2.3.20–2.3.21 | 7.6.3–9.3.0 | 8.2.2–9.0.0 |
| 2.3.10 | 7.6.3–9.0.0 | 8.2.2–9.0.0 |
| 2.3.0 | 7.6.3–9.0.0 | 8.2.2–8.13.0 |
| 2.2.20–2.2.21 | 7.6.3–8.14 | 7.3.1–8.11.1 |
| 2.2.0–2.2.10 | 7.6.3–8.14 | 7.3.1–8.10.0 |
| 2.1.20–2.1.21 | 7.6.3–8.12.1 | 7.3.1–8.7.2 |
| 2.1.0–2.1.10 | 7.6.3–8.10 | 7.3.1–8.7.2 |
| 2.0.20–2.0.21 | 6.8.3–8.8 | 7.1.3–8.5 |
| 2.0.0 | 6.8.3–8.5 | 7.1.3–8.3.1 |
| 1.9.20–1.9.25 | 6.8.3–8.1.1 | 4.2.2–8.1.0 |
| 1.9.0–1.9.10 | 6.8.3–7.6.0 | 4.2.2–7.4.0 |
| 1.8.20–1.8.22 | 6.8.3–7.6.0 | 4.1.3–7.4.0 |
| 1.8.0–1.8.11 | 6.8.3–7.3.3 | 4.1.3–7.2.1 |
| 1.7.20–1.7.22 | 6.7.1–7.1.1 | 3.6.4–7.0.4 |
| 1.7.0–1.7.10 | 6.7.1–7.0.2 | 3.4.3–7.0.2 |
| 1.6.20–1.6.21 | 6.1.1–7.0.2 | 3.4.3–7.0.2 |

```js
import assert from "node:assert/strict";
import { firstSupporting, supports } from "@velella/ebb/compat";

const agp = "pkg:generic/android/agp";
const gradle = "pkg:generic/gradle";
const java = "pkg:generic/java";

assert.equal(supports(agp, "8.0.2", gradle, "8.0").status, "supported");
assert.equal(supports(agp, "8.0.2", java, "11").status, "not-supported");
assert.equal(firstSupporting(gradle, java, "21").version, "8.5.0");
```

## Selected runtime APIs

| API or setting | Lifecycle change | Why it is covered |
| --- | --- | --- |
| JDK Nashorn scripting API | The bundled engine and `jdk.nashorn.api.scripting` are removed in JDK 15. [JEP 372](https://openjdk.org/jeps/372). | Applications embedding JavaScript can still import `NashornScriptEngineFactory` in Java or Kotlin. |
| Go `io/ioutil` | Deprecated in Go 1.16. It remains available. [Go 1.16 release notes](https://go.dev/doc/go1.16#ioutil). | Existing code still imports the package. Go publishes an `io` or `os` replacement for each export. |
| Go `GODEBUG=asynctimerchan` | Removed in Go 1.27. [Go 1.27 release notes](https://go.dev/doc/go1.27#runtime). | Projects can still carry this timer compatibility setting from a prior upgrade. |
| .NET `BinaryFormatter.Serialize` and `Deserialize` | Marked obsolete (`SYSLIB0011`) in .NET 5. The built-in implementation throws on .NET 9 and later. [Obsoletion](https://learn.microsoft.com/en-us/dotnet/core/compatibility/core-libraries/5.0/binaryformatter-serialization-obsolete), [removal](https://learn.microsoft.com/en-us/dotnet/core/compatibility/serialization/9.0/binaryformatter-removal). | Applications reading or writing older serialized data can still contain these calls. |


`rulesFor()` retrieves usage rules. Compare each rule's `vers` with the
project's target runtime, then use its `usage` matchers to identify affected
source. The [rule format](/rules/#source-scoped-rules) defines the matcher
fields. `check()` returns the runtime's lifecycle verdict.

```js
import assert from "node:assert/strict";
import { check, rulesFor } from "@velella/ebb";
import { versContains } from "@velella/ebb/vers";

for (const [purl, target, ruleId] of [
  ["pkg:generic/java", "17.0.0", "java.api.nashorn.removed"],
  ["pkg:generic/golang", "1.27.0", "go.godebug.asynctimerchan.removed"],
  ["pkg:generic/dotnet", "10.0.0", "dotnet.api.binaryformatter.removed"],
]) {
  const rule = rulesFor(purl).find(({ id }) => id === ruleId);
  assert.ok(rule && rule.usage.length && versContains(rule.vers, target));
  assert.equal(check(purl, target).matches.some(({ ruleId: id }) => id === ruleId), false);
}
```
