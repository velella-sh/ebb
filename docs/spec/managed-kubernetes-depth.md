---
title: Managed Kubernetes channels and plans
description: Support context by GKE release channel, EKS support stage and AKS support plan.
layout: doc
permalink: /spec/managed-kubernetes-depth/
---

`check(purl, version, { context })` reports GKE, EKS and AKS minor windows on the `managed-service` [support context](https://velella.sh/ebb/spec/support-context/) layer. The data comes from the [GKE release schedule](https://cloud.google.com/kubernetes-engine/docs/release-schedule), the [EKS version lifecycle](https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html) and the [AKS supported versions](https://learn.microsoft.com/en-us/azure/aks/supported-kubernetes-versions).

| Service | Context | Window |
| --- | --- | --- |
| `pkg:generic/google-gke` | none | Standard support, with the auto-upgrade date of every channel |
| `pkg:generic/google-gke` | `stream`: `rapid`, `regular`, `stable`, `extended` | That channel's availability and auto-upgrade; `extended` runs to the extended support end |
| `pkg:generic/amazon-eks` | none | Standard support |
| `pkg:generic/amazon-eks` | `plan: "extended"` | Extended support |
| `pkg:generic/azure-aks` | none | Community support |
| `pkg:generic/azure-aks` | `plan: "lts"` | Long-term support |

- Pass `asOf`. Without it, every window matches and the report lists its end date in `conditions` only.
- After a window ends the layer is `unknown`. A paid window is never assumed.
- A date the vendor marks as not final is shown with its precision and `(estimated)`, and never bounds a window.
- AKS month dates end on the last day of the month only while the AKS page states that policy.
- A channel date does not say when a particular cluster upgrades. Cluster version skew is not covered.
- A revised window keeps its earlier wording in `conditions`.

Coverage, unresolved minors and source age are recorded in `metrics/coverage/managed-kubernetes-depth.json`. The `managed-kubernetes-depth-6` acceptance key checks the packed candidate with `check()`.
