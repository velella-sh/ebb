---
title: Serverless lifecycle stages
description: Google Cloud Run functions deprecation and decommission by generation, and Azure Functions support by worker model.
layout: doc
permalink: /spec/serverless-lifecycle/
---

`check(purl, version, { context })` reports these stages in the `managed-service` layer of `supportContext`. The data comes from [Cloud Run functions runtime support](https://cloud.google.com/functions/docs/runtime-support) and [supported languages in Azure Functions](https://learn.microsoft.com/en-us/azure/azure-functions/supported-languages).

| Subject | Version | Context |
| --- | --- | --- |
| `pkg:generic/google-cloud-functions-runtime/nodejs22` | any, such as `1.0.0` | `provider: "google-cloud-functions"`, `plan: "1st-gen"` or `"run-functions"` |
| `pkg:generic/azure-functions-dotnet` | the .NET release, such as `8.0.0` | `provider: "azure-functions"`, `stream: "in-process"` or `"isolated"` |
| `pkg:generic/azure-functions-node`, `-powershell`, `-python` | the language release | `provider: "azure-functions"` |

- Google deprecation reports `unsupported` and decommission reports `end-of-life`, even when both fall on one day.
- Azure end of support reports `unsupported`. Microsoft states no shutdown day, so none is reported.
- A missing generation or worker model reports `unknown`. One model's date is never applied to another.
- A month, a blank cell or a link to another policy is not a date. Such entries are listed as unresolved.
- Pass `asOf`. Without it, support context matches every phase and reports the latest one.

Coverage, unresolved entries and source age are recorded in `metrics/coverage/serverless-lifecycle.json`. The `serverless-lifecycle-5` acceptance key checks the packed candidate with `check()`.
