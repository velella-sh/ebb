---
title: Component identifiers and PURL aliases
description: Choose a package identifier and resolve reviewed aliases without changing stored rule keys.
layout: doc
permalink: /identifiers/
---

Use a [registered Package URL type](https://github.com/package-url/purl-spec/blob/70765e8fb475604072b9d476c2aae2d5df469a5b/purl-types-index.json) when the identified artifact and namespace agree with its definition. For example, use `pkg:pypi/django` for the Python package, `pkg:docker/library/postgres` for the official image, and `pkg:github/nodejs/node` for the upstream Node.js repository. The registry version and VERS range remain separate from the component identity. See [rule fields](https://velella.sh/ebb/spec/rule/) and [component matching](https://velella.sh/ebb/spec/matching/#elf-match-01).

| Audit class | Identifier to use |
| --- | --- |
| Registered type | Use the registered artifact identity with a namespace confirmed by the upstream project. The reviewed repository PURLs also resolve to their existing Ebb rule keys. |
| Proposed type | Use the existing `pkg:generic` identity for a hosted service selector until its type and subtype naming are registered. `pkg:service` remains a [proposal](https://github.com/package-url/purl-spec/discussions/878). |
| No confirmed type | Use `pkg:generic/<product>` for a unique product and `pkg:generic/<vendor>/<product>` when the vendor is needed to disambiguate it. Existing keys retain their spelling. A project repository identifies an upstream project but cannot stand in for its individual features, build commands, distribution packages or hosted deployments. |

An image identified by Docker or OCI has its own lifecycle. The image variant table describes which base OS version an image contains. Use the base OS PURL to look up that OS separately. An image and its base OS are distinct entities.

## Browser extensions

Pass the integer `manifest_version` as a string. For example, `check("pkg:generic/browser-extension/chrome/manifest", "2")` reports removal. This scope describes the current platform. The version argument identifies neither the browser release nor the extension package release.

| Platform PURL | Manifest V2 policy | Successor |
| --- | --- | --- |
| `pkg:generic/browser-extension/chrome/manifest` | [Chrome 139 and later](https://developer.chrome.com/docs/extensions/develop/migrate/mv2-deprecation-timeline) cannot run MV2, including enterprise installs. [Chrome 139 stable](https://developer.chrome.com/release-notes/139) shipped on 2025-08-05. Store delisting is a separate event. | Manifest V3 |
| `pkg:generic/browser-extension/edge-consumer/manifest` | [Microsoft](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/manifest-v3) lists November 2026 for consumer retirement. The rule page shows month precision and the match has no day. | Manifest V3 |
| `pkg:generic/browser-extension/edge-enterprise/manifest` | The [enterprise timeline](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/manifest-v3) forecasts deprecation in early 2027. No confirmed retirement date. | No verdict |
| `pkg:generic/browser-extension/firefox/manifest` | [Mozilla documents continued MV2 distribution](https://extensionworkshop.com/documentation/publish/distribute-manifest-versions/). No retirement announced in this guidance. | No verdict |

For API usage, append the exact, case-sensitive global symbol to `pkg:generic/browser-extension/<browser>/symbol/`. Query only symbols observed in the extension. JavaScript and TypeScript use the same spelling. Ordinary package queries still exclude symbol-only rules.

| Symbol PURL | Manifest versions | Status and replacement |
| --- | --- | --- |
| `pkg:generic/browser-extension/chrome/symbol/chrome.browserAction` | 3 | [Removed in MV3](https://developer.chrome.com/docs/extensions/mv2/reference/browserAction). Use [chrome.action](https://developer.chrome.com/docs/extensions/develop/migrate/api-calls). |
| `pkg:generic/browser-extension/edge/symbol/chrome.browserAction` | 3 | [Edge lists browserAction for MV2 and action for MV3](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/api-support). Use `chrome.action`. |
| `pkg:generic/browser-extension/firefox/symbol/browser.extension.getURL` | 2 and 3 | [Deprecated by Mozilla](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/extension/getURL). Use `browser.runtime.getURL`. |

For a deprecated `manifest.json` key, append the key exactly as the manifest spells it to `pkg:generic/browser-extension/<browser>/manifest-key/` and pass the extension's `manifest_version`. A property nested in another key, such as `options_ui.browser_style`, uses its own name.

| Manifest key PURL | Manifest versions | Status and replacement |
| --- | --- | --- |
| `pkg:generic/browser-extension/chrome/manifest-key/browser_action` | 3 | [Replaced by `action`](https://developer.chrome.com/docs/extensions/develop/migrate/api-calls) |
| `pkg:generic/browser-extension/chrome/manifest-key/page_action` | 3 | [Replaced by `action`](https://developer.chrome.com/docs/extensions/develop/migrate/api-calls) |
| `pkg:generic/browser-extension/chrome/manifest-key/background.scripts` | 3 | [Replaced by `background.service_worker`](https://github.com/GoogleChrome/developer.chrome.com/blob/c3430fa52f4a9140873be6313e06ae27786059fd/site/en/docs/extensions/migrating/to-service-workers/index.md) |
| `pkg:generic/browser-extension/chrome/manifest-key/background.page` | 3 | [Replaced by `background.service_worker`](https://github.com/GoogleChrome/developer.chrome.com/blob/c3430fa52f4a9140873be6313e06ae27786059fd/site/en/docs/extensions/migrating/to-service-workers/index.md) |
| `pkg:generic/browser-extension/chrome/manifest-key/background.persistent` | 3 | [Removed from the manifest](https://github.com/GoogleChrome/developer.chrome.com/blob/c3430fa52f4a9140873be6313e06ae27786059fd/site/en/docs/extensions/migrating/to-service-workers/index.md) |
| `pkg:generic/browser-extension/firefox/manifest-key/browser_action` | 3 | [Replaced by `action`](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/browser_action) |
| `pkg:generic/browser-extension/firefox/manifest-key/browser_style` | 3 | [Deprecated by Mozilla](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/user_interface/Browser_styles). Ship your own CSS. |

These API and manifest key notices give no exact event day. A response with `coverage: "none"` leaves the lifecycle unknown.

## Web APIs

A web API symbol is `pkg:generic/web-api/<browser>/<context>/symbol/<Interface.member>`, and the version is the browser release. See the [web API removals contract](https://velella.sh/ebb/spec/web-api-removals/).

## Stable generic identities

On 19 December 2026 the [type index](https://github.com/package-url/purl-spec/blob/70765e8fb475604072b9d476c2aae2d5df469a5b/purl-types-index.json) had no dedicated type for these identities. The [generic definition](https://github.com/package-url/purl-spec/blob/70765e8fb475604072b9d476c2aae2d5df469a5b/types/generic-definition.json) leaves namespace choice to publishers. [Virtual packages](https://github.com/package-url/purl-spec/blob/70765e8fb475604072b9d476c2aae2d5df469a5b/types/virtual-definition.json) represent abstract requirements. Ebb retains the following concrete keys. No migration is scheduled for 0.2.8.

Use the exact case and path in the [reviewed inventory](https://github.com/velella-sh/ebb/blob/main/metrics/purl/remaining.json). Review new keys there before adding rules.

- Managed services use a single provider-qualified service name such as `pkg:generic/azure-aks`. A hosted engine, runtime or runner selector uses the service as namespace, as in `pkg:generic/aws-rds/mysql`. Keep the selector intact. Its upstream package has a separate lifecycle.
- Kubernetes API kinds use `pkg:generic/kubernetes/<api-group>/<Kind>`. Supply the API version separately. Preserve group changes even for the same Kind. Feature gates use `pkg:generic/kubernetes/feature-gate/<GateName>`. The Kubernetes repository alias applies only to Kubernetes releases.
- Distributions and system release lines use a single unqualified name such as `pkg:generic/ubuntu` or `pkg:generic/linux-cip`. Package types such as deb, apk and rpm identify individual packages. Image tags and repository names do not alias a distribution.

Only published pairs resolve as aliases. Store `azure-aks` and `google-gke` and accept their long forms below for queries. Never infer aliases from vendor names, case changes or shared suffixes.

### Installed examples

Call `check(purl, version, "2026-12-19")`. The route shows whether the match carries `matchedVia: "alias"`. An `ok` result with `coverage: "none"` means the identity is unknown and says nothing about support.

| PURL | Version | Status | Route |
| --- | --- | --- | --- |
| `pkg:generic/azure-aks` | `1.23.0` | `end-of-life` | direct |
| `pkg:generic/azure-kubernetes-service` | `1.23.0` | `end-of-life` | alias |
| `pkg:generic/google-gke` | `1.23.0` | `end-of-life` | direct |
| `pkg:generic/google-kubernetes-engine` | `1.23.0` | `end-of-life` | alias |
| `pkg:generic/kubernetes/extensions/Ingress` | `1.0.0-beta.1` | `removed` | direct |
| `pkg:generic/kubernetes/extensions/ingress` | `1.0.0-beta.1` | `no-data` | coverage none |
| `pkg:generic/ubuntu` | `18.04` | `end-of-life` | direct |
| `pkg:generic/linux/ubuntu` | `18.04` | `no-data` | coverage none |

## Cloud SDKs and platform APIs

Check an installed SDK by its package coordinates. Check a hosted API separately with the version selected by the request. For example, `pkg:generic/github-rest-api@2022-11-28` splits into `check("pkg:generic/github-rest-api", "2022-11-28", "2026-12-20")`. A client package version alone cannot establish the API version.

| Vendor schedule | Component and release line | Event and migration |
| --- | --- | --- |
| [AWS JavaScript](https://github.com/aws/aws-sdk-js/blob/master/README.md) | `pkg:npm/aws-sdk` 2.x | Support ended 2025-09-08. Choose the v3 client for each service. The existing npm deprecation remains independently visible. |
| [AWS Java](https://github.com/aws/aws-sdk-java/blob/master/README.md) | `pkg:maven/com.amazonaws/aws-java-sdk` 1.x and its `-bom`, `-core`, `-s3`, `-ec2` and `-dynamodb` artifacts | Support ended 2025-12-31. Migrate to Java SDK 2.x. Other artifacts require their own coordinates. |
| [Azure Service Bus](https://learn.microsoft.com/en-us/azure/service-bus-messaging/service-bus-amqp-dotnet) | All `pkg:maven/com.microsoft.azure/azure-servicebus` releases | Support ended 2026-09-30. Use `com.azure:azure-messaging-servicebus`. AMQP can still work. The WCF Relay exception prevents a blanket retirement claim for WindowsAzure.ServiceBus. |
| [Google Gemini libraries](https://aistudio.google.com/docs/libraries) | All `pkg:npm/%40google/generativeai` releases | Deprecated 2025-11-30. Use `@google/genai`. Other Google Cloud libraries and individual model retirements have independent schedules. |
| [GitHub REST](https://docs.github.com/en/rest/about-the-rest-api/api-versions) | `pkg:generic/github-rest-api@2022-11-28` | Support ends 2028-03-10. Set `X-GitHub-Api-Version` to `2026-03-10` after testing the changes. |
| [Google Ad Manager SOAP](https://developers.google.com/ad-manager/api/soap/deprecation) | `pkg:generic/google-ad-manager-soap-api` with `v202602`, `v202605` or `v202608` | Sunsets on 2027-03-01, 2027-06-01 and 2028-03-01 respectively. Migrate to the Ad Manager API. The cutoff for new clients is a separate event. |

Google Cloud [deprecated the Generative AI module in the Vertex AI SDK](https://docs.cloud.google.com/vertex-ai/docs/core-release-notes) on 2025-06-24. That notice covers a module. Applying it to every installation of `google-cloud-aiplatform` would flag unrelated uses.

The [AWS matrix](https://docs.aws.amazon.com/sdkref/latest/guide/version-support-matrix.html) identifies Boto2 as out of support but lists a general availability date and a 1.x line. The [boto project](https://github.com/boto/boto/blob/master/README.rst) describes 2.49.0 and recommends boto3 without a cutoff day. Ebb leaves `pkg:pypi/boto` outside this dated import. The [Google Ads timetable](https://developers.google.com/google-ads/api/docs/sunset-dates) gives tentative months for upcoming versions. Those months cannot establish a retirement day.

The six `platform-*` importers read provider notices on demand. Each rule links to the source and an immutable capture. The evidence gates rerun the parser against the capture and compare the component, range, event, date and replacement. The packed consumer test checks the dates and successor identities independently.

## Hosted AI models

Use the exact model identifier accepted by the serving API. These are hosted selectors under the
generic PURL type. Pass the same selector as the version, or append it to the PURL after `@`.
The `lexicographic` VERS scheme compares model identifiers literally.

| Serving API | Canonical PURL |
| --- | --- |
| OpenAI API | `pkg:generic/openai-api/gpt-5` |
| Claude API | `pkg:generic/anthropic-api/claude-sonnet-4-5-20250929` |
| Gemini API | `pkg:generic/gemini-api/gemini-2.0-flash` |
| Amazon Bedrock in US East (N. Virginia) | `pkg:generic/aws-bedrock/us-east-1/anthropic.claude-sonnet-4-5-20250929-v1:0` |

```ts
import { check } from "@velella/ebb";

check("pkg:generic/openai-api/gpt-5", "gpt-5", "2026-12-20");
```

Snapshots and rolling IDs each have their own lifecycle. When a provider explicitly includes an alias
in the same notice, Ebb records the alias as an exact selector with the same evidence. For example,
Anthropic includes `claude-sonnet-4-5` in the notice for `claude-sonnet-4-5-20250929`.
Direct APIs, gateway APIs, regions and cross-region inference profiles have separate scopes.
For Bedrock, put the AWS Region in the namespace. The lookup needs a published ID and Region
combination. For Gemini, use the short model ID from the notice without the `models/` resource prefix.

```sh
ebb upcoming --ecosystem ai-models --within 90d
```

Gemini's earliest possible shutdown dates appear as estimated. A rerouted ID can remain usable by
existing projects after deprecation. The [model source inventory](../metrics/coverage/ai-models.json)
records the reviewed namespaces and catalog coverage.

## Reviewed aliases

The [published alias table](https://velella.sh/ebb/api/v1/aliases.json) lists reviewed repository and service identities. Lookup follows either direction when the requested identity has no exact stored rule. `check()` and `checkAll()` mark a match resolved through the table with `matchedVia: "alias"`. `rulesFor()` returns the original stored rules. All three compare the version using the original rule's VERS. An existing exact PURL takes precedence when the active data contains both identities.

## CPE 2.3 input

`check()`, `checkAll()`, `ebb check`, and `ebb sbom enrich` accept reviewed
[CPE 2.3 formatted strings](https://csrc.nist.gov/pubs/ir/7695/final).
For example, the following identifier resolves to `pkg:github/nodejs/node`.

<!-- example: exit 1 -->
```sh
ebb check 'cpe:2.3:a:nodejs:node.js:18.20.8:*:*:*:lts:*:*:*' --json
```

Ebb checks all 11 attributes and treats a backslash-escaped colon as part of its field.
It resolves the part, vendor and product as a case-insensitive exact key.
The [reviewed CPE registry](https://github.com/velella-sh/ebb/blob/main/registry/tables/cpe-aliases.json)
records each canonical PURL and its non-deprecated NVD dictionary record. The seven
attributes after the version must all be ANY (`*`) or NA (`-`), or must match the
reviewed record's qualifiers as a tuple. Ebb checks the release using the target
PURL's lifecycle rules, with `matchedVia: "alias"` on matching check results.

A concrete CPE version supplies the release when the caller omits one. Ebb unescapes
the version and preserves its case. A wildcard or NA version supplies no release.
The explicit version to `check()` or `ebb check` takes precedence. For `checkAll()`,
pass the CPE string in `purl` and supply the release in the required `version` field.

Unmapped, ambiguous, malformed, and URI-bound CPEs (such as `cpe:/a:…`) have no
lifecycle coverage. With a release, JSON checks return `status: "ok"`,
`coverage: "none"`, and an empty `matches` array. Without a release they return
`status: "no-data"`. A mapped CPE without a release follows the versionless check
contract, which can return `version-dependent`.

The [coverage inventory](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/cpe-input.json)
compares the recorded endoflife.date product catalog with Ebb's existing rule
identities and explains the gaps. The catalog helps identify coverage candidates.
Lifecycle findings continue to cite the maintainers and registries in the rules.

### endoflife.date product mappings

Ebb joins a rule or its reviewed canonical PURL to an endoflife.date product only when that product publishes the same PURL identity. The identity consists of type, namespace and name under the PURL type’s case rules. Versions, qualifiers and subpaths are ignored.

If one identity identifies multiple products, Ebb reports the ambiguity and records no product for that identity. Ebb never derives a PURL from a product name, CPE or vendor namespace. CPEs are recorded only as metadata alongside a verified PURL join. Ebb imports identifiers and their evidence URL and review day. All lifecycle fields come from Ebb rule evidence. A weekly CI job refreshes the mapping. [Alias schema](https://velella.sh/ebb/api/v1/schemas/aliases.v1.schema.json) · [endoflife.date API](https://endoflife.date/docs/api/v1/)

## Audit the registry

The audit counts stored rules and generic rules reachable through a reviewed registered PURL alias.

| Snapshot | Generic rule rows | Reachable rules | Reachable share |
| --- | ---: | ---: | ---: |
| December baseline | 620 | 447 / 922 | 48.5% |
| 0.2.2 with aliases | 620 | 530 / 922 | 57.5% |
| 0.2.5 projection | 392 | 530 / 922 | 57.5% |
| 19 December 2026 | 779 | 2265 / 3064 | 73.9% |

The current snapshot contains 442 generic identities. The counts below group them by the reason for retaining each key.

| Reason to keep a generic identity | Identities | Rule rows |
| --- | ---: | ---: |
| Managed service awaiting a registered type | 143 | 323 |
| Distribution or system release line | 11 | 50 |
| Kubernetes API kind | 42 | 50 |
| Feature or setting inside a project | 190 | 193 |
| Helm chart | 40 | 40 |
| Rejected repository candidate | 16 | 123 |

[Baseline](https://github.com/velella-sh/ebb/blob/main/metrics/purl/baseline-2026-12.json) · [0.2.2 result](https://github.com/velella-sh/ebb/blob/main/metrics/purl/after-0.2.2.json) · [Remaining generic identities](https://github.com/velella-sh/ebb/blob/main/metrics/purl/remaining.json)

```sh
npm run build
node dist/tools/purl/purl-audit.js
node dist/tools/purl/purl-audit.js --ref 862a418 --json
node dist/tools/purl/purl-audit.js --remaining
node dist/tools/purl/purl-audit.js --migration-md
```

Pass `--input <file>` to reproduce the alias table using a saved response from the upstream `/api/v1/products/full` endpoint. See the [migration note](https://velella.sh/ebb/migration-canonical-purls/) for affected rule IDs and release policy.
