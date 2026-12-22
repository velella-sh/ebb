---
title: Lambda operation blocks
description: Separate Lambda deprecation, function-creation block and function-update block dates with revision history.
layout: doc
permalink: /spec/lambda-consequences/
---

AWS Lambda runtime rules carry `consequences` milestones as defined by the [lifecycle consequences contract](https://velella.sh/ebb/spec/lifecycle-consequences/). The data comes from the supported table on [Lambda runtimes](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html) and the deprecated table on the [runtime support policy](https://docs.aws.amazon.com/lambda/latest/dg/runtime-support-policy.html), joined on the runtime identifier.

- A runtime can be deprecated while creating or updating functions is still allowed.
- A block date that was still in the future when read is `projected`. It is not an observed shutdown.
- An empty or `N/A` cell produces no milestone. No shutdown is inferred.
- A moved date replaces only its own milestone, and the milestone `note` keeps the previous date.

Coverage, unresolved runtimes and source age are recorded in `metrics/coverage/lambda-consequences.json`. The `lambda-consequences-5` acceptance key checks the packed candidate with `check()`.
