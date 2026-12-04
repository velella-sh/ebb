// Generated file - do not edit directly. Run npm run build:ecosystems.
import type { RegistryV2, RegistryV2Rule } from "../../registry.js";

export const ecosystem = "kubernetes" as const;

export const rules: readonly RegistryV2Rule[] = [
  {
    id: "kubernetes.extensions.ingress.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/extensions/Ingress",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "Ingress extensions/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the extensions/v1beta1 API version of Ingress is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "networking.k8s.io/v1 Ingress, available since v1.19",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/networking.k8s.io/Ingress",
        name: "networking.k8s.io/v1 Ingress",
        kind: "successor",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.19. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep routing behavior unchanged: the same hosts, paths, and backends.",
        "In networking.k8s.io/v1, spec.backend is renamed spec.defaultBackend, and each backend's serviceName and servicePort become service.name and service.port.number (or service.port.name for a named port).",
        "pathType is required on every path in networking.k8s.io/v1; use ImplementationSpecific to keep the old undefined behavior, or Prefix or Exact if that is what was intended.",
        "If an Ingress is selected by an ingress class annotation, check the IngressClass resource still matches.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the Ingress apiVersion",
          instructions: "Change the reported `apiVersion` to `networking.k8s.io/v1`.",
          targets: "declaration",
        },
        {
          id: "rewrite-backends",
          title: "Rewrite backends and paths",
          instructions:
            "Rename spec.backend to spec.defaultBackend, convert serviceName and servicePort to the service.name and service.port forms, and add a pathType to every path.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other Ingress declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old Ingress API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.networking-k8s-io.ingress.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/networking.k8s.io/Ingress",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "Ingress networking.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the networking.k8s.io/v1beta1 API version of Ingress is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "networking.k8s.io/v1 Ingress, available since v1.19",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/networking.k8s.io/Ingress",
        name: "networking.k8s.io/v1 Ingress",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.19. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep routing behavior unchanged: the same hosts, paths, and backends.",
        "In networking.k8s.io/v1, spec.backend is renamed spec.defaultBackend, and each backend's serviceName and servicePort become service.name and service.port.number (or service.port.name for a named port).",
        "pathType is required on every path in networking.k8s.io/v1; use ImplementationSpecific to keep the old undefined behavior, or Prefix or Exact if that is what was intended.",
        "If an Ingress is selected by an ingress class annotation, check the IngressClass resource still matches.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the Ingress apiVersion",
          instructions: "Change the reported `apiVersion` to `networking.k8s.io/v1`.",
          targets: "declaration",
        },
        {
          id: "rewrite-backends",
          title: "Rewrite backends and paths",
          instructions:
            "Rename spec.backend to spec.defaultBackend, convert serviceName and servicePort to the service.name and service.port forms, and add a pathType to every path.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other Ingress declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old Ingress API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.batch.cronjob.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/batch/CronJob",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "CronJob batch/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the batch/v1beta1 API version of CronJob is no longer served as of v1.25, which was released on 2022-08-23.",
    severity: "high",
    replacement: "batch/v1 CronJob, available since v1.21",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/batch/CronJob",
        name: "batch/v1 CronJob",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.21. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2022-08-23",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes v1.25: Combiner (release announcement, 2022-08-23)",
        url: "https://kubernetes.io/blog/2022/08/23/kubernetes-v1-25-release/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2022/08/23/kubernetes-v1-25-release/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the schedule, job template, and concurrency and history settings unchanged.",
        "The migration guide lists no notable changes between batch/v1beta1 and batch/v1 for CronJob.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the CronJob apiVersion",
          instructions:
            "Change the reported `apiVersion` to `batch/v1` and adjust the fields below that differ between the two versions.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other CronJob declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old API version of CronJob, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.policy.podsecuritypolicy.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/policy/PodSecurityPolicy",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "PodSecurityPolicy policy/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the policy/v1beta1 API version of PodSecurityPolicy is no longer served as of v1.25, which was released on 2022-08-23.",
    severity: "high",
    replacement: "Pod Security Admission or a 3rd party admission webhook",
    deadline: "2022-08-23",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-10-17",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes v1.25: Combiner (release announcement, 2022-08-23)",
        url: "https://kubernetes.io/blog/2022/08/23/kubernetes-v1-25-release/",
        accessedAt: "2026-10-17",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2022/08/23/kubernetes-v1-25-release/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-10-17",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "PodSecurityPolicy has no drop-in replacement: the admission controller was removed together with the API, so the policy must be re-expressed.",
        "Decide the intended Pod Security Standard (privileged, baseline, or restricted) for each namespace the policy covered before changing anything.",
        "Remove Roles and ClusterRoles that grant `use` on the PodSecurityPolicy once it is gone.",
      ],
      steps: [
        {
          id: "choose-replacement",
          title: "Choose a replacement policy",
          instructions:
            "Replace the PodSecurityPolicy with Pod Security Admission labels on the affected namespaces, or with a third-party admission webhook, as the Kubernetes migration guide describes.",
          targets: "declaration",
        },
        {
          id: "remove-policy-rbac",
          title: "Remove references to the policy",
          instructions:
            "Delete the PodSecurityPolicy manifest and any Role or ClusterRole rule that grants `use` on it.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubectl label --dry-run=server --overwrite ns --all pod-security.kubernetes.io/enforce=baseline",
          purpose:
            "Preview which existing pods would violate the chosen Pod Security Standard, without changing any namespace.",
        },
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the remaining manifests against the target Kubernetes version.",
        },
      ],
    },
  },
  {
    id: "kubernetes.autoscaling.horizontalpodautoscaler.v2beta2.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/autoscaling/HorizontalPodAutoscaler",
    vers: "vers:semver/2.0.0-beta.2",
    event: "removed",
    title: "HorizontalPodAutoscaler autoscaling/v2beta2 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the autoscaling/v2beta2 API version of HorizontalPodAutoscaler is no longer served as of v1.26, which was released on 2022-12-09.",
    severity: "high",
    replacement: "autoscaling/v2 HorizontalPodAutoscaler, available since v1.23",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/autoscaling/HorizontalPodAutoscaler",
        name: "autoscaling/v2 HorizontalPodAutoscaler",
        kind: "upgrade",
        vers: "vers:semver/2.0.0",
        note: "Served starting in Kubernetes 1.23. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2022-12-09",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes v1.26: Electrifying (release announcement, 2022-12-09)",
        url: "https://kubernetes.io/blog/2022/12/09/kubernetes-v1-26-release/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2022/12/09/kubernetes-v1-26-release/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the scaling targets and the min and max replica counts unchanged.",
        "In autoscaling/v2, targetAverageUtilization is replaced by target.averageUtilization together with target.type: Utilization.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the HorizontalPodAutoscaler apiVersion",
          instructions:
            "Change the reported `apiVersion` to `autoscaling/v2` and rewrite any metric target fields that use the old names.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other HorizontalPodAutoscaler declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.admissionregistration-k8s-io.mutatingwebhookconfiguration.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/admissionregistration.k8s.io/MutatingWebhookConfiguration",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "MutatingWebhookConfiguration admissionregistration.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the admissionregistration.k8s.io/v1beta1 API version of MutatingWebhookConfiguration is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "admissionregistration.k8s.io/v1 MutatingWebhookConfiguration, available since v1.16",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/admissionregistration.k8s.io/MutatingWebhookConfiguration",
        name: "admissionregistration.k8s.io/v1 MutatingWebhookConfiguration",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.16. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (admissionregistration.k8s.io/v1 MutatingWebhookConfiguration, available since v1.16) can differ in required fields or field names from the removed version; read the MutatingWebhookConfiguration entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the MutatingWebhookConfiguration apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (admissionregistration.k8s.io/v1 MutatingWebhookConfiguration, available since v1.16).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for MutatingWebhookConfiguration, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other MutatingWebhookConfiguration declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old MutatingWebhookConfiguration API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.admissionregistration-k8s-io.validatingwebhookconfiguration.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/admissionregistration.k8s.io/ValidatingWebhookConfiguration",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "ValidatingWebhookConfiguration admissionregistration.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the admissionregistration.k8s.io/v1beta1 API version of ValidatingWebhookConfiguration is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "admissionregistration.k8s.io/v1 ValidatingWebhookConfiguration, available since v1.16",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/admissionregistration.k8s.io/ValidatingWebhookConfiguration",
        name: "admissionregistration.k8s.io/v1 ValidatingWebhookConfiguration",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.16. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (admissionregistration.k8s.io/v1 ValidatingWebhookConfiguration, available since v1.16) can differ in required fields or field names from the removed version; read the ValidatingWebhookConfiguration entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the ValidatingWebhookConfiguration apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (admissionregistration.k8s.io/v1 ValidatingWebhookConfiguration, available since v1.16).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for ValidatingWebhookConfiguration, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other ValidatingWebhookConfiguration declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old ValidatingWebhookConfiguration API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.apiextensions-k8s-io.customresourcedefinition.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/apiextensions.k8s.io/CustomResourceDefinition",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "CustomResourceDefinition apiextensions.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the apiextensions.k8s.io/v1beta1 API version of CustomResourceDefinition is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "apiextensions.k8s.io/v1 CustomResourceDefinition, available since v1.16",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/apiextensions.k8s.io/CustomResourceDefinition",
        name: "apiextensions.k8s.io/v1 CustomResourceDefinition",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.16. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (apiextensions.k8s.io/v1 CustomResourceDefinition, available since v1.16) can differ in required fields or field names from the removed version; read the CustomResourceDefinition entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the CustomResourceDefinition apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (apiextensions.k8s.io/v1 CustomResourceDefinition, available since v1.16).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for CustomResourceDefinition, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other CustomResourceDefinition declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old CustomResourceDefinition API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.apiregistration-k8s-io.apiservice.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/apiregistration.k8s.io/APIService",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "APIService apiregistration.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the apiregistration.k8s.io/v1beta1 API version of APIService is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "apiregistration.k8s.io/v1 APIService, available since v1.10",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/apiregistration.k8s.io/APIService",
        name: "apiregistration.k8s.io/v1 APIService",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.10. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (apiregistration.k8s.io/v1 APIService, available since v1.10) can differ in required fields or field names from the removed version; read the APIService entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the APIService apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (apiregistration.k8s.io/v1 APIService, available since v1.10).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for APIService, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other APIService declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old APIService API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.apps.daemonset.v1beta2.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/apps/DaemonSet",
    vers: "vers:semver/1.0.0-beta.2",
    event: "removed",
    title: "DaemonSet apps/v1beta2 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the apps/v1beta2 API version of DaemonSet is no longer served as of v1.16, which was released on 2019-09-18.",
    severity: "high",
    replacement: "apps/v1 DaemonSet, available since v1.9",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/apps/DaemonSet",
        name: "apps/v1 DaemonSet",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.9. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2019-09-18",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title:
          "Kubernetes 1.16: Custom Resources, Overhauled Metrics, and Volume Extensions (release announcement, 2019-09-18)",
        url: "https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        archivedAt: "2026-10-20",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (apps/v1 DaemonSet, available since v1.9) can differ in required fields or field names from the removed version; read the DaemonSet entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the DaemonSet apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (apps/v1 DaemonSet, available since v1.9).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for DaemonSet, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other DaemonSet declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old DaemonSet API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.apps.deployment.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/apps/Deployment",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "Deployment apps/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the apps/v1beta1 API version of Deployment is no longer served as of v1.16, which was released on 2019-09-18.",
    severity: "high",
    replacement: "apps/v1 Deployment, available since v1.9",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/apps/Deployment",
        name: "apps/v1 Deployment",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.9. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2019-09-18",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title:
          "Kubernetes 1.16: Custom Resources, Overhauled Metrics, and Volume Extensions (release announcement, 2019-09-18)",
        url: "https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        archivedAt: "2026-10-20",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (apps/v1 Deployment, available since v1.9) can differ in required fields or field names from the removed version; read the Deployment entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the Deployment apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (apps/v1 Deployment, available since v1.9).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for Deployment, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other Deployment declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old Deployment API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.apps.deployment.v1beta2.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/apps/Deployment",
    vers: "vers:semver/1.0.0-beta.2",
    event: "removed",
    title: "Deployment apps/v1beta2 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the apps/v1beta2 API version of Deployment is no longer served as of v1.16, which was released on 2019-09-18.",
    severity: "high",
    replacement: "apps/v1 Deployment, available since v1.9",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/apps/Deployment",
        name: "apps/v1 Deployment",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.9. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2019-09-18",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title:
          "Kubernetes 1.16: Custom Resources, Overhauled Metrics, and Volume Extensions (release announcement, 2019-09-18)",
        url: "https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        archivedAt: "2026-10-20",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (apps/v1 Deployment, available since v1.9) can differ in required fields or field names from the removed version; read the Deployment entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the Deployment apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (apps/v1 Deployment, available since v1.9).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for Deployment, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other Deployment declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old Deployment API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.apps.replicaset.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/apps/ReplicaSet",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "ReplicaSet apps/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the apps/v1beta1 API version of ReplicaSet is no longer served as of v1.16, which was released on 2019-09-18.",
    severity: "high",
    replacement: "apps/v1 ReplicaSet, available since v1.9",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/apps/ReplicaSet",
        name: "apps/v1 ReplicaSet",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.9. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2019-09-18",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title:
          "Kubernetes 1.16: Custom Resources, Overhauled Metrics, and Volume Extensions (release announcement, 2019-09-18)",
        url: "https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        archivedAt: "2026-10-20",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (apps/v1 ReplicaSet, available since v1.9) can differ in required fields or field names from the removed version; read the ReplicaSet entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the ReplicaSet apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (apps/v1 ReplicaSet, available since v1.9).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for ReplicaSet, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other ReplicaSet declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old ReplicaSet API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.apps.replicaset.v1beta2.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/apps/ReplicaSet",
    vers: "vers:semver/1.0.0-beta.2",
    event: "removed",
    title: "ReplicaSet apps/v1beta2 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the apps/v1beta2 API version of ReplicaSet is no longer served as of v1.16, which was released on 2019-09-18.",
    severity: "high",
    replacement: "apps/v1 ReplicaSet, available since v1.9",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/apps/ReplicaSet",
        name: "apps/v1 ReplicaSet",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.9. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2019-09-18",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title:
          "Kubernetes 1.16: Custom Resources, Overhauled Metrics, and Volume Extensions (release announcement, 2019-09-18)",
        url: "https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        archivedAt: "2026-10-20",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (apps/v1 ReplicaSet, available since v1.9) can differ in required fields or field names from the removed version; read the ReplicaSet entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the ReplicaSet apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (apps/v1 ReplicaSet, available since v1.9).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for ReplicaSet, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other ReplicaSet declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old ReplicaSet API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.apps.statefulset.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/apps/StatefulSet",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "StatefulSet apps/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the apps/v1beta1 API version of StatefulSet is no longer served as of v1.16, which was released on 2019-09-18.",
    severity: "high",
    replacement: "apps/v1 StatefulSet, available since v1.9",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/apps/StatefulSet",
        name: "apps/v1 StatefulSet",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.9. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2019-09-18",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title:
          "Kubernetes 1.16: Custom Resources, Overhauled Metrics, and Volume Extensions (release announcement, 2019-09-18)",
        url: "https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        archivedAt: "2026-10-20",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (apps/v1 StatefulSet, available since v1.9) can differ in required fields or field names from the removed version; read the StatefulSet entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the StatefulSet apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (apps/v1 StatefulSet, available since v1.9).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for StatefulSet, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other StatefulSet declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old StatefulSet API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.apps.statefulset.v1beta2.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/apps/StatefulSet",
    vers: "vers:semver/1.0.0-beta.2",
    event: "removed",
    title: "StatefulSet apps/v1beta2 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the apps/v1beta2 API version of StatefulSet is no longer served as of v1.16, which was released on 2019-09-18.",
    severity: "high",
    replacement: "apps/v1 StatefulSet, available since v1.9",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/apps/StatefulSet",
        name: "apps/v1 StatefulSet",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.9. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2019-09-18",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title:
          "Kubernetes 1.16: Custom Resources, Overhauled Metrics, and Volume Extensions (release announcement, 2019-09-18)",
        url: "https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        archivedAt: "2026-10-20",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (apps/v1 StatefulSet, available since v1.9) can differ in required fields or field names from the removed version; read the StatefulSet entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the StatefulSet apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (apps/v1 StatefulSet, available since v1.9).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for StatefulSet, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other StatefulSet declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old StatefulSet API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.authentication-k8s-io.tokenreview.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/authentication.k8s.io/TokenReview",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "TokenReview authentication.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the authentication.k8s.io/v1beta1 API version of TokenReview is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "authentication.k8s.io/v1 TokenReview, available since v1.6",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/authentication.k8s.io/TokenReview",
        name: "authentication.k8s.io/v1 TokenReview",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.6. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (authentication.k8s.io/v1 TokenReview, available since v1.6) can differ in required fields or field names from the removed version; read the TokenReview entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the TokenReview apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (authentication.k8s.io/v1 TokenReview, available since v1.6).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for TokenReview, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other TokenReview declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old TokenReview API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.authorization-k8s-io.localsubjectaccessreview.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/authorization.k8s.io/LocalSubjectAccessReview",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "LocalSubjectAccessReview authorization.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the authorization.k8s.io/v1beta1 API version of LocalSubjectAccessReview is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "authorization.k8s.io/v1 LocalSubjectAccessReview, available since v1.6",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/authorization.k8s.io/LocalSubjectAccessReview",
        name: "authorization.k8s.io/v1 LocalSubjectAccessReview",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.6. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (authorization.k8s.io/v1 LocalSubjectAccessReview, available since v1.6) can differ in required fields or field names from the removed version; read the LocalSubjectAccessReview entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the LocalSubjectAccessReview apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (authorization.k8s.io/v1 LocalSubjectAccessReview, available since v1.6).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for LocalSubjectAccessReview, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other LocalSubjectAccessReview declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old LocalSubjectAccessReview API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.authorization-k8s-io.selfsubjectaccessreview.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/authorization.k8s.io/SelfSubjectAccessReview",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "SelfSubjectAccessReview authorization.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the authorization.k8s.io/v1beta1 API version of SelfSubjectAccessReview is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "authorization.k8s.io/v1 SelfSubjectAccessReview, available since v1.6",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/authorization.k8s.io/SelfSubjectAccessReview",
        name: "authorization.k8s.io/v1 SelfSubjectAccessReview",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.6. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (authorization.k8s.io/v1 SelfSubjectAccessReview, available since v1.6) can differ in required fields or field names from the removed version; read the SelfSubjectAccessReview entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the SelfSubjectAccessReview apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (authorization.k8s.io/v1 SelfSubjectAccessReview, available since v1.6).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for SelfSubjectAccessReview, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other SelfSubjectAccessReview declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old SelfSubjectAccessReview API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.authorization-k8s-io.selfsubjectrulesreview.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/authorization.k8s.io/SelfSubjectRulesReview",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "SelfSubjectRulesReview authorization.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the authorization.k8s.io/v1beta1 API version of SelfSubjectRulesReview is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "authorization.k8s.io/v1 SelfSubjectRulesReview, available since v1.6",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/authorization.k8s.io/SelfSubjectRulesReview",
        name: "authorization.k8s.io/v1 SelfSubjectRulesReview",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.6. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (authorization.k8s.io/v1 SelfSubjectRulesReview, available since v1.6) can differ in required fields or field names from the removed version; read the SelfSubjectRulesReview entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the SelfSubjectRulesReview apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (authorization.k8s.io/v1 SelfSubjectRulesReview, available since v1.6).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for SelfSubjectRulesReview, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other SelfSubjectRulesReview declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old SelfSubjectRulesReview API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.authorization-k8s-io.subjectaccessreview.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/authorization.k8s.io/SubjectAccessReview",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "SubjectAccessReview authorization.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the authorization.k8s.io/v1beta1 API version of SubjectAccessReview is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "authorization.k8s.io/v1 SubjectAccessReview, available since v1.6",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/authorization.k8s.io/SubjectAccessReview",
        name: "authorization.k8s.io/v1 SubjectAccessReview",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.6. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (authorization.k8s.io/v1 SubjectAccessReview, available since v1.6) can differ in required fields or field names from the removed version; read the SubjectAccessReview entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the SubjectAccessReview apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (authorization.k8s.io/v1 SubjectAccessReview, available since v1.6).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for SubjectAccessReview, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other SubjectAccessReview declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old SubjectAccessReview API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.autoscaling.horizontalpodautoscaler.v2beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/autoscaling/HorizontalPodAutoscaler",
    vers: "vers:semver/2.0.0-beta.1",
    event: "removed",
    title: "HorizontalPodAutoscaler autoscaling/v2beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the autoscaling/v2beta1 API version of HorizontalPodAutoscaler is no longer served as of v1.25, which was released on 2022-08-23.",
    severity: "high",
    replacement: "autoscaling/v2 HorizontalPodAutoscaler, available since v1.23",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/autoscaling/HorizontalPodAutoscaler",
        name: "autoscaling/v2 HorizontalPodAutoscaler",
        kind: "upgrade",
        vers: "vers:semver/2.0.0",
        note: "Served starting in Kubernetes 1.23. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2022-08-23",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes v1.25: Combiner (release announcement, 2022-08-23)",
        url: "https://kubernetes.io/blog/2022/08/23/kubernetes-v1-25-release/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2022/08/23/kubernetes-v1-25-release/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (autoscaling/v2 HorizontalPodAutoscaler, available since v1.23) can differ in required fields or field names from the removed version; read the HorizontalPodAutoscaler entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the HorizontalPodAutoscaler apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (autoscaling/v2 HorizontalPodAutoscaler, available since v1.23).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for HorizontalPodAutoscaler, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other HorizontalPodAutoscaler declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old HorizontalPodAutoscaler API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.certificates-k8s-io.certificatesigningrequest.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/certificates.k8s.io/CertificateSigningRequest",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "CertificateSigningRequest certificates.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the certificates.k8s.io/v1beta1 API version of CertificateSigningRequest is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "certificates.k8s.io/v1 CertificateSigningRequest, available since v1.19",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/certificates.k8s.io/CertificateSigningRequest",
        name: "certificates.k8s.io/v1 CertificateSigningRequest",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.19. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (certificates.k8s.io/v1 CertificateSigningRequest, available since v1.19) can differ in required fields or field names from the removed version; read the CertificateSigningRequest entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the CertificateSigningRequest apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (certificates.k8s.io/v1 CertificateSigningRequest, available since v1.19).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for CertificateSigningRequest, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other CertificateSigningRequest declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old CertificateSigningRequest API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.coordination-k8s-io.lease.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/coordination.k8s.io/Lease",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "Lease coordination.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the coordination.k8s.io/v1beta1 API version of Lease is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "coordination.k8s.io/v1 Lease, available since v1.14",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/coordination.k8s.io/Lease",
        name: "coordination.k8s.io/v1 Lease",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.14. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (coordination.k8s.io/v1 Lease, available since v1.14) can differ in required fields or field names from the removed version; read the Lease entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the Lease apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (coordination.k8s.io/v1 Lease, available since v1.14).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for Lease, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other Lease declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old Lease API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.discovery-k8s-io.endpointslice.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/discovery.k8s.io/EndpointSlice",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "EndpointSlice discovery.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the discovery.k8s.io/v1beta1 API version of EndpointSlice is no longer served as of v1.25, which was released on 2022-08-23.",
    severity: "high",
    replacement: "discovery.k8s.io/v1 EndpointSlice, available since v1.21",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/discovery.k8s.io/EndpointSlice",
        name: "discovery.k8s.io/v1 EndpointSlice",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.21. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2022-08-23",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes v1.25: Combiner (release announcement, 2022-08-23)",
        url: "https://kubernetes.io/blog/2022/08/23/kubernetes-v1-25-release/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2022/08/23/kubernetes-v1-25-release/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (discovery.k8s.io/v1 EndpointSlice, available since v1.21) can differ in required fields or field names from the removed version; read the EndpointSlice entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the EndpointSlice apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (discovery.k8s.io/v1 EndpointSlice, available since v1.21).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for EndpointSlice, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other EndpointSlice declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old EndpointSlice API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.events-k8s-io.event.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/events.k8s.io/Event",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "Event events.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the events.k8s.io/v1beta1 API version of Event is no longer served as of v1.25, which was released on 2022-08-23.",
    severity: "high",
    replacement: "events.k8s.io/v1 Event, available since v1.19",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/events.k8s.io/Event",
        name: "events.k8s.io/v1 Event",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.19. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2022-08-23",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes v1.25: Combiner (release announcement, 2022-08-23)",
        url: "https://kubernetes.io/blog/2022/08/23/kubernetes-v1-25-release/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2022/08/23/kubernetes-v1-25-release/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (events.k8s.io/v1 Event, available since v1.19) can differ in required fields or field names from the removed version; read the Event entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the Event apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (events.k8s.io/v1 Event, available since v1.19).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for Event, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other Event declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old Event API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.extensions.daemonset.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/extensions/DaemonSet",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "DaemonSet extensions/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the extensions/v1beta1 API version of DaemonSet is no longer served as of v1.16, which was released on 2019-09-18.",
    severity: "high",
    replacement: "apps/v1 DaemonSet, available since v1.9",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/apps/DaemonSet",
        name: "apps/v1 DaemonSet",
        kind: "successor",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.9. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2019-09-18",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title:
          "Kubernetes 1.16: Custom Resources, Overhauled Metrics, and Volume Extensions (release announcement, 2019-09-18)",
        url: "https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        archivedAt: "2026-10-20",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (apps/v1 DaemonSet, available since v1.9) can differ in required fields or field names from the removed version; read the DaemonSet entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the DaemonSet apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (apps/v1 DaemonSet, available since v1.9).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for DaemonSet, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other DaemonSet declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old DaemonSet API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.extensions.deployment.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/extensions/Deployment",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "Deployment extensions/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the extensions/v1beta1 API version of Deployment is no longer served as of v1.16, which was released on 2019-09-18.",
    severity: "high",
    replacement: "apps/v1 Deployment, available since v1.9",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/apps/Deployment",
        name: "apps/v1 Deployment",
        kind: "successor",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.9. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2019-09-18",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title:
          "Kubernetes 1.16: Custom Resources, Overhauled Metrics, and Volume Extensions (release announcement, 2019-09-18)",
        url: "https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        archivedAt: "2026-10-20",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (apps/v1 Deployment, available since v1.9) can differ in required fields or field names from the removed version; read the Deployment entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the Deployment apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (apps/v1 Deployment, available since v1.9).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for Deployment, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other Deployment declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old Deployment API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.extensions.networkpolicy.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/extensions/NetworkPolicy",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "NetworkPolicy extensions/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the extensions/v1beta1 API version of NetworkPolicy is no longer served as of v1.16, which was released on 2019-09-18.",
    severity: "high",
    replacement: "networking.k8s.io/v1 NetworkPolicy, available since v1.8",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/networking.k8s.io/NetworkPolicy",
        name: "networking.k8s.io/v1 NetworkPolicy",
        kind: "successor",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.8. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2019-09-18",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title:
          "Kubernetes 1.16: Custom Resources, Overhauled Metrics, and Volume Extensions (release announcement, 2019-09-18)",
        url: "https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        archivedAt: "2026-10-20",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (networking.k8s.io/v1 NetworkPolicy, available since v1.8) can differ in required fields or field names from the removed version; read the NetworkPolicy entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the NetworkPolicy apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (networking.k8s.io/v1 NetworkPolicy, available since v1.8).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for NetworkPolicy, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other NetworkPolicy declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old NetworkPolicy API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.extensions.podsecuritypolicy.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/extensions/PodSecurityPolicy",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "PodSecurityPolicy extensions/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the extensions/v1beta1 API version of PodSecurityPolicy is no longer served as of v1.16, which was released on 2019-09-18.",
    severity: "high",
    replacement: "policy/v1beta1 PodSecurityPolicy, available since v1.10",
    deadline: "2019-09-18",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-10-17",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title:
          "Kubernetes 1.16: Custom Resources, Overhauled Metrics, and Volume Extensions (release announcement, 2019-09-18)",
        url: "https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        accessedAt: "2026-10-20",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        archivedAt: "2026-10-20",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-10-20",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (policy/v1beta1 PodSecurityPolicy, available since v1.10) can differ in required fields or field names from the removed version; read the PodSecurityPolicy entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the PodSecurityPolicy apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (policy/v1beta1 PodSecurityPolicy, available since v1.10).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for PodSecurityPolicy, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other PodSecurityPolicy declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old PodSecurityPolicy API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.extensions.replicaset.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/extensions/ReplicaSet",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "ReplicaSet extensions/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the extensions/v1beta1 API version of ReplicaSet is no longer served as of v1.16, which was released on 2019-09-18.",
    severity: "high",
    replacement: "apps/v1 ReplicaSet, available since v1.9",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/apps/ReplicaSet",
        name: "apps/v1 ReplicaSet",
        kind: "successor",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.9. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2019-09-18",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title:
          "Kubernetes 1.16: Custom Resources, Overhauled Metrics, and Volume Extensions (release announcement, 2019-09-18)",
        url: "https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
        archivedAt: "2026-10-20",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (apps/v1 ReplicaSet, available since v1.9) can differ in required fields or field names from the removed version; read the ReplicaSet entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the ReplicaSet apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (apps/v1 ReplicaSet, available since v1.9).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for ReplicaSet, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other ReplicaSet declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old ReplicaSet API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.flowcontrol-apiserver-k8s-io.flowschema.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/flowcontrol.apiserver.k8s.io/FlowSchema",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "FlowSchema flowcontrol.apiserver.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the flowcontrol.apiserver.k8s.io/v1beta1 API version of FlowSchema is no longer served as of v1.26, which was released on 2022-12-09.",
    severity: "high",
    replacement: "flowcontrol.apiserver.k8s.io/v1 FlowSchema, available since v1.29",
    deadline: "2022-12-09",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-12-04",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes v1.26: Electrifying (release announcement, 2022-12-09)",
        url: "https://kubernetes.io/blog/2022/12/09/kubernetes-v1-26-release/",
        accessedAt: "2026-12-04",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2022/12/09/kubernetes-v1-26-release/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-12-04",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "Choose an API version served by the target cluster. The migration guide documents the v1beta2 transition for Kubernetes 1.26–1.28 and stable v1 from 1.29.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the FlowSchema apiVersion",
          instructions: "On Kubernetes 1.29 or later, set the manifest apiVersion to flowcontrol.apiserver.k8s.io/v1.",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for FlowSchema, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other FlowSchema declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old FlowSchema API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
    replacements: [
      {
        purl: "pkg:generic/kubernetes/flowcontrol.apiserver.k8s.io/FlowSchema",
        name: "flowcontrol.apiserver.k8s.io/v1 FlowSchema",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served since Kubernetes 1.29. For clusters on 1.26–1.28, follow the historical v1beta2 migration path.",
      },
    ],
  },
  {
    id: "kubernetes.flowcontrol-apiserver-k8s-io.flowschema.v1beta2.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/flowcontrol.apiserver.k8s.io/FlowSchema",
    vers: "vers:semver/1.0.0-beta.2",
    event: "removed",
    title: "FlowSchema flowcontrol.apiserver.k8s.io/v1beta2 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the flowcontrol.apiserver.k8s.io/v1beta2 API version of FlowSchema is no longer served as of v1.29, which was released on 2023-12-13.",
    severity: "high",
    replacement: "flowcontrol.apiserver.k8s.io/v1 FlowSchema, available since v1.29",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/flowcontrol.apiserver.k8s.io/FlowSchema",
        name: "flowcontrol.apiserver.k8s.io/v1 FlowSchema",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.29. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2023-12-13",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes v1.29: Mandala (release announcement, 2023-12-13)",
        url: "https://kubernetes.io/blog/2023/12/13/kubernetes-v1-29-release/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://kubernetes.io/blog/2023/12/13/kubernetes-v1-29-release/",
        archivedAt: "2026-10-20",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (flowcontrol.apiserver.k8s.io/v1 FlowSchema, available since v1.29) can differ in required fields or field names from the removed version; read the FlowSchema entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the FlowSchema apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (flowcontrol.apiserver.k8s.io/v1 FlowSchema, available since v1.29).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for FlowSchema, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other FlowSchema declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old FlowSchema API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.flowcontrol-apiserver-k8s-io.flowschema.v1beta3.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/flowcontrol.apiserver.k8s.io/FlowSchema",
    vers: "vers:semver/1.0.0-beta.3",
    event: "removed",
    title: "FlowSchema flowcontrol.apiserver.k8s.io/v1beta3 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the flowcontrol.apiserver.k8s.io/v1beta3 API version of FlowSchema is no longer served as of v1.32, which was released on 2024-12-11.",
    severity: "high",
    replacement: "flowcontrol.apiserver.k8s.io/v1 FlowSchema, available since v1.29",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/flowcontrol.apiserver.k8s.io/FlowSchema",
        name: "flowcontrol.apiserver.k8s.io/v1 FlowSchema",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.29. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2024-12-11",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes v1.32: Penelope (release announcement, 2024-12-11)",
        url: "https://kubernetes.io/blog/2024/12/11/kubernetes-v1-32-release/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://kubernetes.io/blog/2024/12/11/kubernetes-v1-32-release/",
        archivedAt: "2026-10-20",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (flowcontrol.apiserver.k8s.io/v1 FlowSchema, available since v1.29) can differ in required fields or field names from the removed version; read the FlowSchema entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the FlowSchema apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (flowcontrol.apiserver.k8s.io/v1 FlowSchema, available since v1.29).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for FlowSchema, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other FlowSchema declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old FlowSchema API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.flowcontrol-apiserver-k8s-io.prioritylevelconfiguration.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/flowcontrol.apiserver.k8s.io/PriorityLevelConfiguration",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "PriorityLevelConfiguration flowcontrol.apiserver.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the flowcontrol.apiserver.k8s.io/v1beta1 API version of PriorityLevelConfiguration is no longer served as of v1.26, which was released on 2022-12-09.",
    severity: "high",
    replacement: "flowcontrol.apiserver.k8s.io/v1 PriorityLevelConfiguration, available since v1.29",
    deadline: "2022-12-09",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-12-04",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes v1.26: Electrifying (release announcement, 2022-12-09)",
        url: "https://kubernetes.io/blog/2022/12/09/kubernetes-v1-26-release/",
        accessedAt: "2026-12-04",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2022/12/09/kubernetes-v1-26-release/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-12-04",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "Choose an API version served by the target cluster. The migration guide documents the v1beta2 transition for Kubernetes 1.26–1.28 and stable v1 from 1.29.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the PriorityLevelConfiguration apiVersion",
          instructions: "On Kubernetes 1.29 or later, set the manifest apiVersion to flowcontrol.apiserver.k8s.io/v1.",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Rename spec.limited.assuredConcurrencyShares to spec.limited.nominalConcurrencyShares. In v1, an explicit zero stays zero. Check the migration guide before applying.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other PriorityLevelConfiguration declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old PriorityLevelConfiguration API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
    replacements: [
      {
        purl: "pkg:generic/kubernetes/flowcontrol.apiserver.k8s.io/PriorityLevelConfiguration",
        name: "flowcontrol.apiserver.k8s.io/v1 PriorityLevelConfiguration",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served since Kubernetes 1.29. For clusters on 1.26–1.28, follow the historical v1beta2 migration path.",
      },
    ],
  },
  {
    id: "kubernetes.flowcontrol-apiserver-k8s-io.prioritylevelconfiguration.v1beta2.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/flowcontrol.apiserver.k8s.io/PriorityLevelConfiguration",
    vers: "vers:semver/1.0.0-beta.2",
    event: "removed",
    title: "PriorityLevelConfiguration flowcontrol.apiserver.k8s.io/v1beta2 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the flowcontrol.apiserver.k8s.io/v1beta2 API version of PriorityLevelConfiguration is no longer served as of v1.29, which was released on 2023-12-13.",
    severity: "high",
    replacement: "flowcontrol.apiserver.k8s.io/v1 PriorityLevelConfiguration, available since v1.29",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/flowcontrol.apiserver.k8s.io/PriorityLevelConfiguration",
        name: "flowcontrol.apiserver.k8s.io/v1 PriorityLevelConfiguration",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.29. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2023-12-13",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes v1.29: Mandala (release announcement, 2023-12-13)",
        url: "https://kubernetes.io/blog/2023/12/13/kubernetes-v1-29-release/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://kubernetes.io/blog/2023/12/13/kubernetes-v1-29-release/",
        archivedAt: "2026-10-20",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (flowcontrol.apiserver.k8s.io/v1 PriorityLevelConfiguration, available since v1.29) can differ in required fields or field names from the removed version; read the PriorityLevelConfiguration entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the PriorityLevelConfiguration apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (flowcontrol.apiserver.k8s.io/v1 PriorityLevelConfiguration, available since v1.29).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for PriorityLevelConfiguration, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other PriorityLevelConfiguration declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old PriorityLevelConfiguration API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.flowcontrol-apiserver-k8s-io.prioritylevelconfiguration.v1beta3.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/flowcontrol.apiserver.k8s.io/PriorityLevelConfiguration",
    vers: "vers:semver/1.0.0-beta.3",
    event: "removed",
    title: "PriorityLevelConfiguration flowcontrol.apiserver.k8s.io/v1beta3 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the flowcontrol.apiserver.k8s.io/v1beta3 API version of PriorityLevelConfiguration is no longer served as of v1.32, which was released on 2024-12-11.",
    severity: "high",
    replacement: "flowcontrol.apiserver.k8s.io/v1 PriorityLevelConfiguration, available since v1.29",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/flowcontrol.apiserver.k8s.io/PriorityLevelConfiguration",
        name: "flowcontrol.apiserver.k8s.io/v1 PriorityLevelConfiguration",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.29. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2024-12-11",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes v1.32: Penelope (release announcement, 2024-12-11)",
        url: "https://kubernetes.io/blog/2024/12/11/kubernetes-v1-32-release/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://kubernetes.io/blog/2024/12/11/kubernetes-v1-32-release/",
        archivedAt: "2026-10-20",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (flowcontrol.apiserver.k8s.io/v1 PriorityLevelConfiguration, available since v1.29) can differ in required fields or field names from the removed version; read the PriorityLevelConfiguration entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the PriorityLevelConfiguration apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (flowcontrol.apiserver.k8s.io/v1 PriorityLevelConfiguration, available since v1.29).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for PriorityLevelConfiguration, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other PriorityLevelConfiguration declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old PriorityLevelConfiguration API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.networking-k8s-io.ingressclass.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/networking.k8s.io/IngressClass",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "IngressClass networking.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the networking.k8s.io/v1beta1 API version of IngressClass is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "networking.k8s.io/v1 IngressClass, available since v1.19",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/networking.k8s.io/IngressClass",
        name: "networking.k8s.io/v1 IngressClass",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.19. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (networking.k8s.io/v1 IngressClass, available since v1.19) can differ in required fields or field names from the removed version; read the IngressClass entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the IngressClass apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (networking.k8s.io/v1 IngressClass, available since v1.19).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for IngressClass, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other IngressClass declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old IngressClass API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.node-k8s-io.runtimeclass.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/node.k8s.io/RuntimeClass",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "RuntimeClass node.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the node.k8s.io/v1beta1 API version of RuntimeClass is no longer served as of v1.25, which was released on 2022-08-23.",
    severity: "high",
    replacement: "node.k8s.io/v1 RuntimeClass, available since v1.20",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/node.k8s.io/RuntimeClass",
        name: "node.k8s.io/v1 RuntimeClass",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.20. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2022-08-23",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes v1.25: Combiner (release announcement, 2022-08-23)",
        url: "https://kubernetes.io/blog/2022/08/23/kubernetes-v1-25-release/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2022/08/23/kubernetes-v1-25-release/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (node.k8s.io/v1 RuntimeClass, available since v1.20) can differ in required fields or field names from the removed version; read the RuntimeClass entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the RuntimeClass apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (node.k8s.io/v1 RuntimeClass, available since v1.20).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for RuntimeClass, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other RuntimeClass declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old RuntimeClass API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.policy.poddisruptionbudget.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/policy/PodDisruptionBudget",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "PodDisruptionBudget policy/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the policy/v1beta1 API version of PodDisruptionBudget is no longer served as of v1.25, which was released on 2022-08-23.",
    severity: "high",
    replacement: "policy/v1 PodDisruptionBudget, available since v1.21",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/policy/PodDisruptionBudget",
        name: "policy/v1 PodDisruptionBudget",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.21. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2022-08-23",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes v1.25: Combiner (release announcement, 2022-08-23)",
        url: "https://kubernetes.io/blog/2022/08/23/kubernetes-v1-25-release/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2022/08/23/kubernetes-v1-25-release/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (policy/v1 PodDisruptionBudget, available since v1.21) can differ in required fields or field names from the removed version; read the PodDisruptionBudget entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the PodDisruptionBudget apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (policy/v1 PodDisruptionBudget, available since v1.21).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for PodDisruptionBudget, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other PodDisruptionBudget declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old PodDisruptionBudget API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.rbac-authorization-k8s-io.clusterrole.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/rbac.authorization.k8s.io/ClusterRole",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "ClusterRole rbac.authorization.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the rbac.authorization.k8s.io/v1beta1 API version of ClusterRole is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "rbac.authorization.k8s.io/v1 ClusterRole, available since v1.8",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/rbac.authorization.k8s.io/ClusterRole",
        name: "rbac.authorization.k8s.io/v1 ClusterRole",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.8. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (rbac.authorization.k8s.io/v1 ClusterRole, available since v1.8) can differ in required fields or field names from the removed version; read the ClusterRole entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the ClusterRole apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (rbac.authorization.k8s.io/v1 ClusterRole, available since v1.8).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for ClusterRole, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other ClusterRole declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old ClusterRole API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.rbac-authorization-k8s-io.clusterrolebinding.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/rbac.authorization.k8s.io/ClusterRoleBinding",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "ClusterRoleBinding rbac.authorization.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the rbac.authorization.k8s.io/v1beta1 API version of ClusterRoleBinding is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "rbac.authorization.k8s.io/v1 ClusterRoleBinding, available since v1.8",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/rbac.authorization.k8s.io/ClusterRoleBinding",
        name: "rbac.authorization.k8s.io/v1 ClusterRoleBinding",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.8. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (rbac.authorization.k8s.io/v1 ClusterRoleBinding, available since v1.8) can differ in required fields or field names from the removed version; read the ClusterRoleBinding entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the ClusterRoleBinding apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (rbac.authorization.k8s.io/v1 ClusterRoleBinding, available since v1.8).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for ClusterRoleBinding, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other ClusterRoleBinding declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old ClusterRoleBinding API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.rbac-authorization-k8s-io.role.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/rbac.authorization.k8s.io/Role",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "Role rbac.authorization.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the rbac.authorization.k8s.io/v1beta1 API version of Role is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "rbac.authorization.k8s.io/v1 Role, available since v1.8",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/rbac.authorization.k8s.io/Role",
        name: "rbac.authorization.k8s.io/v1 Role",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.8. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (rbac.authorization.k8s.io/v1 Role, available since v1.8) can differ in required fields or field names from the removed version; read the Role entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the Role apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (rbac.authorization.k8s.io/v1 Role, available since v1.8).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for Role, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other Role declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old Role API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.rbac-authorization-k8s-io.rolebinding.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/rbac.authorization.k8s.io/RoleBinding",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "RoleBinding rbac.authorization.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the rbac.authorization.k8s.io/v1beta1 API version of RoleBinding is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "rbac.authorization.k8s.io/v1 RoleBinding, available since v1.8",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/rbac.authorization.k8s.io/RoleBinding",
        name: "rbac.authorization.k8s.io/v1 RoleBinding",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.8. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (rbac.authorization.k8s.io/v1 RoleBinding, available since v1.8) can differ in required fields or field names from the removed version; read the RoleBinding entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the RoleBinding apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (rbac.authorization.k8s.io/v1 RoleBinding, available since v1.8).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for RoleBinding, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other RoleBinding declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old RoleBinding API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.scheduling-k8s-io.priorityclass.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/scheduling.k8s.io/PriorityClass",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "PriorityClass scheduling.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the scheduling.k8s.io/v1beta1 API version of PriorityClass is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "scheduling.k8s.io/v1 PriorityClass, available since v1.14",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/scheduling.k8s.io/PriorityClass",
        name: "scheduling.k8s.io/v1 PriorityClass",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.14. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (scheduling.k8s.io/v1 PriorityClass, available since v1.14) can differ in required fields or field names from the removed version; read the PriorityClass entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the PriorityClass apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (scheduling.k8s.io/v1 PriorityClass, available since v1.14).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for PriorityClass, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other PriorityClass declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old PriorityClass API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.storage-k8s-io.csidriver.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/storage.k8s.io/CSIDriver",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "CSIDriver storage.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the storage.k8s.io/v1beta1 API version of CSIDriver is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "storage.k8s.io/v1 CSIDriver",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/storage.k8s.io/CSIDriver",
        name: "storage.k8s.io/v1 CSIDriver",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (storage.k8s.io/v1 CSIDriver) can differ in required fields or field names from the removed version; read the CSIDriver entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the CSIDriver apiVersion",
          instructions: "Change the reported `apiVersion` to the replacement version (storage.k8s.io/v1 CSIDriver).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for CSIDriver, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other CSIDriver declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old CSIDriver API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.storage-k8s-io.csinode.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/storage.k8s.io/CSINode",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "CSINode storage.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the storage.k8s.io/v1beta1 API version of CSINode is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "storage.k8s.io/v1 CSINode",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/storage.k8s.io/CSINode",
        name: "storage.k8s.io/v1 CSINode",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (storage.k8s.io/v1 CSINode) can differ in required fields or field names from the removed version; read the CSINode entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the CSINode apiVersion",
          instructions: "Change the reported `apiVersion` to the replacement version (storage.k8s.io/v1 CSINode).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for CSINode, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other CSINode declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old CSINode API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.storage-k8s-io.csistoragecapacity.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/storage.k8s.io/CSIStorageCapacity",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "CSIStorageCapacity storage.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the storage.k8s.io/v1beta1 API version of CSIStorageCapacity is no longer served as of v1.27, which was released on 2023-04-11.",
    severity: "high",
    replacement: "storage.k8s.io/v1 CSIStorageCapacity, available since v1.24",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/storage.k8s.io/CSIStorageCapacity",
        name: "storage.k8s.io/v1 CSIStorageCapacity",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Served starting in Kubernetes 1.24. Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2023-04-11",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes v1.27: Chill Vibes (release announcement, 2023-04-11)",
        url: "https://kubernetes.io/blog/2023/04/11/kubernetes-v1-27-release/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://kubernetes.io/blog/2023/04/11/kubernetes-v1-27-release/",
        archivedAt: "2026-10-20",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (storage.k8s.io/v1 CSIStorageCapacity, available since v1.24) can differ in required fields or field names from the removed version; read the CSIStorageCapacity entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the CSIStorageCapacity apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (storage.k8s.io/v1 CSIStorageCapacity, available since v1.24).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for CSIStorageCapacity, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other CSIStorageCapacity declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old CSIStorageCapacity API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.storage-k8s-io.storageclass.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/storage.k8s.io/StorageClass",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "StorageClass storage.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the storage.k8s.io/v1beta1 API version of StorageClass is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "storage.k8s.io/v1 StorageClass",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/storage.k8s.io/StorageClass",
        name: "storage.k8s.io/v1 StorageClass",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (storage.k8s.io/v1 StorageClass) can differ in required fields or field names from the removed version; read the StorageClass entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the StorageClass apiVersion",
          instructions: "Change the reported `apiVersion` to the replacement version (storage.k8s.io/v1 StorageClass).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for StorageClass, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other StorageClass declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old StorageClass API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.storage-k8s-io.volumeattachment.v1beta1.removed",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes/storage.k8s.io/VolumeAttachment",
    vers: "vers:semver/1.0.0-beta.1",
    event: "removed",
    title: "VolumeAttachment storage.k8s.io/v1beta1 is no longer served",
    summary:
      "The Kubernetes Deprecated API Migration Guide states that the storage.k8s.io/v1beta1 API version of VolumeAttachment is no longer served as of v1.22, which was released on 2021-08-04.",
    severity: "high",
    replacement: "storage.k8s.io/v1 VolumeAttachment",
    replacements: [
      {
        purl: "pkg:generic/kubernetes/storage.k8s.io/VolumeAttachment",
        name: "storage.k8s.io/v1 VolumeAttachment",
        kind: "upgrade",
        vers: "vers:semver/1.0.0",
        note: "Review the migration guide for field and behavior changes.",
      },
    ],
    deadline: "2021-08-04",
    sources: [
      {
        title: "Kubernetes Deprecated API Migration Guide",
        url: "https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/docs/reference/using-api/deprecation-guide/",
        archivedAt: "2026-10-17",
      },
      {
        title: "Kubernetes 1.22: Reaching New Peaks (release announcement, 2021-08-04)",
        url: "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-20",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the resource's behavior unchanged: the same name, namespace, labels, and spec semantics.",
        "The replacement (storage.k8s.io/v1 VolumeAttachment) can differ in required fields or field names from the removed version; read the VolumeAttachment entry in the Kubernetes Deprecated API Migration Guide and convert the manifest accordingly.",
      ],
      steps: [
        {
          id: "update-api-version",
          title: "Change the VolumeAttachment apiVersion",
          instructions:
            "Change the reported `apiVersion` to the replacement version (storage.k8s.io/v1 VolumeAttachment).",
          targets: "declaration",
        },
        {
          id: "convert-fields",
          title: "Convert fields the new version changed",
          instructions:
            "Apply the field changes the migration guide lists for VolumeAttachment, then check the manifest still expresses the same intent.",
          targets: "declaration",
        },
        {
          id: "align-other-manifests",
          title: "Align other VolumeAttachment declarations",
          instructions:
            "Update every other manifest, Helm template, and kustomize patch or target that names the old VolumeAttachment API version, so the repository agrees.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "kubeconform -strict -summary <manifest-paths>",
          purpose: "Validate the migrated manifests against the schemas of the target Kubernetes version.",
        },
        {
          command: "kubectl apply --dry-run=server -f <manifest-path>",
          purpose: "Ask a cluster on the target version to accept the migrated manifest without applying it.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "For a Helm chart, render it and validate the output.",
        },
      ],
    },
  },
  {
    id: "kubernetes.helm.repository.stable.end-of-life",
    ecosystem: "kubernetes",
    purl: "pkg:generic/helm-repository/stable",
    vers: "vers:semver/*",
    event: "end-of-life",
    title: "Helm stable chart repository is end of life",
    summary:
      "The Helm project retired the stable chart repository: on 2020-11-13 CI was disabled and no further pull requests were accepted, and downloads were redirected to a read-only archive that receives no bug fixes or security patches. The Helm Chart Repository Deprecation Update states those dates and recommended actions.",
    severity: "high",
    replacement:
      "The chart's new maintained repository (see Helm's stable-repo-charts-new-locations list), or adopt the chart yourself",
    deadline: "2020-11-13",
    sources: [
      {
        title: "Helm Chart Repository Deprecation Update (2020-10-30)",
        url: "https://helm.sh/blog/charts-repo-deprecation/",
        accessedAt: "2026-10-26",
        archiveUrl: "https://web.archive.org/web/20261026000000/https://helm.sh/blog/charts-repo-deprecation/",
        archivedAt: "2026-10-26",
      },
      {
        title: "Helm community: stable repository charts — new locations",
        url: "https://github.com/helm/community/blob/main/stable-repo-charts-new-locations.md",
        accessedAt: "2026-10-26",
        archiveUrl:
          "https://web.archive.org/web/20261026000000/https://github.com/helm/community/blob/main/stable-repo-charts-new-locations.md",
        archivedAt: "2026-10-26",
      },
    ],
    provenance: {
      observedAt: "2026-10-26",
      reviewedAt: "2026-10-26",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Replace only Chart.yaml dependencies whose repository is the retired stable URL (https://charts.helm.sh/stable or https://kubernetes-charts.storage.googleapis.com).",
        "Look up the chart name in Helm's stable-repo-charts-new-locations list for the maintainer's new repository; if none exists, consider adopting the chart rather than pinning the archive.",
      ],
      steps: [
        {
          id: "retarget-repository",
          title: "Point the dependency at a maintained repository",
          instructions:
            "Change the reported dependency's repository URL to the chart's new location from the relocation list (or another maintainer-published repository), and set version to a release published there.",
          targets: "declaration",
        },
        {
          id: "align-chart-dependencies",
          title: "Align other Chart.yaml dependencies",
          instructions: "Update every other Chart.yaml dependency that still names the retired stable repository URL.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "helm dependency update <chart-path>",
          purpose: "Fetch the dependency from the new repository and refresh Chart.lock.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "Render the chart and validate the output against Kubernetes schemas.",
        },
      ],
    },
  },
  {
    id: "kubernetes.helm.repository.incubator.end-of-life",
    ecosystem: "kubernetes",
    purl: "pkg:generic/helm-repository/incubator",
    vers: "vers:semver/*",
    event: "end-of-life",
    title: "Helm incubator chart repository is end of life",
    summary:
      "The Helm project retired the incubator chart repository with the same timeline as stable: on 2020-11-13 CI was disabled and no further pull requests were accepted, and downloads were redirected to a read-only archive that receives no bug fixes or security patches. The Helm Chart Repository Deprecation Update states those dates and recommended actions.",
    severity: "high",
    replacement:
      "The chart's new maintained repository (see Helm's stable-repo-charts-new-locations list), or adopt the chart yourself",
    deadline: "2020-11-13",
    sources: [
      {
        title: "Helm Chart Repository Deprecation Update (2020-10-30)",
        url: "https://helm.sh/blog/charts-repo-deprecation/",
        accessedAt: "2026-10-26",
        archiveUrl: "https://web.archive.org/web/20261026000000/https://helm.sh/blog/charts-repo-deprecation/",
        archivedAt: "2026-10-26",
      },
      {
        title: "Helm community: stable repository charts — new locations",
        url: "https://github.com/helm/community/blob/main/stable-repo-charts-new-locations.md",
        accessedAt: "2026-10-26",
        archiveUrl:
          "https://web.archive.org/web/20261026000000/https://github.com/helm/community/blob/main/stable-repo-charts-new-locations.md",
        archivedAt: "2026-10-26",
      },
    ],
    provenance: {
      observedAt: "2026-10-26",
      reviewedAt: "2026-10-26",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Replace only Chart.yaml dependencies whose repository is the retired incubator URL (https://charts.helm.sh/incubator or https://kubernetes-charts-incubator.storage.googleapis.com).",
        "Look up the chart name in Helm's relocation lists for the maintainer's new repository; if none exists, consider adopting the chart rather than pinning the archive.",
      ],
      steps: [
        {
          id: "retarget-repository",
          title: "Point the dependency at a maintained repository",
          instructions:
            "Change the reported dependency's repository URL to the chart's new location from the relocation list (or another maintainer-published repository), and set version to a release published there.",
          targets: "declaration",
        },
        {
          id: "align-chart-dependencies",
          title: "Align other Chart.yaml dependencies",
          instructions:
            "Update every other Chart.yaml dependency that still names the retired incubator repository URL.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "helm dependency update <chart-path>",
          purpose: "Fetch the dependency from the new repository and refresh Chart.lock.",
        },
        {
          command: "helm template <chart-path> | kubeconform -strict -",
          purpose: "Render the chart and validate the output against Kubernetes schemas.",
        },
      ],
    },
  },
  {
    id: "kubernetes.release.end-of-life-1.36",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes",
    vers: "vers:semver/>=1.36.0|<1.37.0",
    event: "scheduled-end-of-life",
    title: "Kubernetes 1.36 reaches end-of-life on 2027-06-28",
    summary:
      "The Kubernetes release history lists Kubernetes 1.36 as supported until its end-of-life date of 2027-06-28; after that the release no longer receives security updates or bug fixes.",
    severity: "low",
    replacement: "Kubernetes 1.37 or later",
    replacements: [
      {
        purl: "pkg:generic/kubernetes",
        name: "Kubernetes 1.37",
        kind: "upgrade",
        vers: "vers:semver/>=1.37.0|<1.38.0",
        note: "Check supported upgrade steps and APIs before moving to this Kubernetes release.",
      },
    ],
    deadline: "2027-06-28",
    sources: [
      {
        title: "Kubernetes release history",
        url: "https://kubernetes.io/releases/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261017000000/https://kubernetes.io/releases/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "kubernetes-2",
    },
    migration: {
      constraints: [
        "Upstream Kubernetes maintains the three most recent minor releases, about twelve months of patch support each; managed providers (EKS, GKE, AKS) retire minors on their own calendars, often sooner.",
        "Kubernetes upgrades one minor version at a time, and the control plane must be raised before the kubelets that talk to it.",
        "Each minor crossed can remove served API versions; read the Kubernetes Deprecated API Migration Guide before upgrading.",
      ],
      steps: [
        {
          id: "raise-control-plane",
          title: "Raise the control plane",
          instructions:
            "Raise the control plane to a supported minor, one version at a time, or let the provider's release channel do it.",
          targets: "declaration",
        },
        {
          id: "raise-nodes",
          title: "Raise the nodes",
          instructions: "Raise every node's kubelet to a version compatible with the new control plane.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new versions deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
  },
  {
    id: "kubernetes.release.end-of-life-1.35",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes",
    vers: "vers:semver/>=1.35.0|<1.36.0",
    event: "scheduled-end-of-life",
    title: "Kubernetes 1.35 reaches end-of-life on 2027-02-28",
    summary:
      "The Kubernetes release history lists Kubernetes 1.35 as supported until its end-of-life date of 2027-02-28; after that the release no longer receives security updates or bug fixes.",
    severity: "low",
    replacement: "Kubernetes 1.37 or later",
    replacements: [
      {
        purl: "pkg:generic/kubernetes",
        name: "Kubernetes 1.37",
        kind: "upgrade",
        vers: "vers:semver/>=1.37.0|<1.38.0",
        note: "Use the latest 1.37 patch and respect supported upgrade steps.",
      },
    ],
    deadline: "2027-02-28",
    sources: [
      {
        title: "Kubernetes release history",
        url: "https://kubernetes.io/releases/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261017000000/https://kubernetes.io/releases/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "kubernetes-2",
    },
    migration: {
      constraints: [
        "Upstream Kubernetes maintains the three most recent minor releases, about twelve months of patch support each; managed providers (EKS, GKE, AKS) retire minors on their own calendars, often sooner.",
        "Kubernetes upgrades one minor version at a time, and the control plane must be raised before the kubelets that talk to it.",
        "Each minor crossed can remove served API versions; read the Kubernetes Deprecated API Migration Guide before upgrading.",
      ],
      steps: [
        {
          id: "raise-control-plane",
          title: "Raise the control plane",
          instructions:
            "Raise the control plane to a supported minor, one version at a time, or let the provider's release channel do it.",
          targets: "declaration",
        },
        {
          id: "raise-nodes",
          title: "Raise the nodes",
          instructions: "Raise every node's kubelet to a version compatible with the new control plane.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new versions deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
  },
  {
    id: "kubernetes.release.end-of-life-1.34",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes",
    vers: "vers:semver/>=1.34.0|<1.35.0",
    event: "end-of-life",
    title: "Kubernetes 1.34 is end-of-life",
    summary:
      "The Kubernetes release history lists Kubernetes 1.34 as end-of-life on 2026-10-27; the release no longer receives security updates or bug fixes.",
    severity: "high",
    replacement: "Kubernetes 1.37 or later",
    replacements: [
      {
        purl: "pkg:generic/kubernetes",
        name: "Kubernetes 1.37",
        kind: "upgrade",
        vers: "vers:semver/>=1.37.0|<1.38.0",
        note: "Use the latest 1.37 patch and respect supported upgrade steps.",
      },
    ],
    deadline: "2026-10-27",
    sources: [
      {
        title: "Kubernetes release history",
        url: "https://kubernetes.io/releases/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261107000000/https://kubernetes.io/releases/",
        archivedAt: "2026-11-07",
      },
    ],
    provenance: {
      observedAt: "2026-11-07",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "kubernetes-2",
    },
    migration: {
      constraints: [
        "Upstream Kubernetes maintains the three most recent minor releases, about twelve months of patch support each; managed providers (EKS, GKE, AKS) retire minors on their own calendars, often sooner.",
        "Kubernetes upgrades one minor version at a time, and the control plane must be raised before the kubelets that talk to it.",
        "Each minor crossed can remove served API versions; read the Kubernetes Deprecated API Migration Guide before upgrading.",
      ],
      steps: [
        {
          id: "raise-control-plane",
          title: "Raise the control plane",
          instructions:
            "Raise the control plane to a supported minor, one version at a time, or let the provider's release channel do it.",
          targets: "declaration",
        },
        {
          id: "raise-nodes",
          title: "Raise the nodes",
          instructions: "Raise every node's kubelet to a version compatible with the new control plane.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new versions deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
  },
  {
    id: "kubernetes.release.end-of-life-1.33",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes",
    vers: "vers:semver/>=1.33.0|<1.34.0",
    event: "end-of-life",
    title: "Kubernetes 1.33 is end-of-life",
    summary:
      "The Kubernetes release history lists Kubernetes 1.33 as end-of-life on 2026-06-28; the release no longer receives security updates or bug fixes.",
    severity: "high",
    replacement: "Kubernetes 1.34 or later",
    replacements: [
      {
        purl: "pkg:generic/kubernetes",
        name: "Kubernetes 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Check supported upgrade steps and APIs before moving to this Kubernetes release.",
      },
    ],
    deadline: "2026-06-28",
    sources: [
      {
        title: "Kubernetes release history",
        url: "https://kubernetes.io/releases/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261017000000/https://kubernetes.io/releases/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "kubernetes-2",
    },
    migration: {
      constraints: [
        "Upstream Kubernetes maintains the three most recent minor releases, about twelve months of patch support each; managed providers (EKS, GKE, AKS) retire minors on their own calendars, often sooner.",
        "Kubernetes upgrades one minor version at a time, and the control plane must be raised before the kubelets that talk to it.",
        "Each minor crossed can remove served API versions; read the Kubernetes Deprecated API Migration Guide before upgrading.",
      ],
      steps: [
        {
          id: "raise-control-plane",
          title: "Raise the control plane",
          instructions:
            "Raise the control plane to a supported minor, one version at a time, or let the provider's release channel do it.",
          targets: "declaration",
        },
        {
          id: "raise-nodes",
          title: "Raise the nodes",
          instructions: "Raise every node's kubelet to a version compatible with the new control plane.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new versions deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
  },
  {
    id: "kubernetes.release.end-of-life-1.32",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes",
    vers: "vers:semver/>=1.32.0|<1.33.0",
    event: "end-of-life",
    title: "Kubernetes 1.32 is end-of-life",
    summary:
      "The Kubernetes release history lists Kubernetes 1.32 as end-of-life on 2026-02-28; the release no longer receives security updates or bug fixes.",
    severity: "high",
    replacement: "Kubernetes 1.34 or later",
    replacements: [
      {
        purl: "pkg:generic/kubernetes",
        name: "Kubernetes 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Use the latest 1.35 patch and respect supported upgrade steps. Kubernetes lists end of life on 2027-02-28.",
      },
    ],
    deadline: "2026-02-28",
    sources: [
      {
        title: "Kubernetes release history",
        url: "https://kubernetes.io/releases/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261017000000/https://kubernetes.io/releases/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "kubernetes-2",
    },
    migration: {
      constraints: [
        "Upstream Kubernetes maintains the three most recent minor releases, about twelve months of patch support each; managed providers (EKS, GKE, AKS) retire minors on their own calendars, often sooner.",
        "Kubernetes upgrades one minor version at a time, and the control plane must be raised before the kubelets that talk to it.",
        "Each minor crossed can remove served API versions; read the Kubernetes Deprecated API Migration Guide before upgrading.",
      ],
      steps: [
        {
          id: "raise-control-plane",
          title: "Raise the control plane",
          instructions:
            "Raise the control plane to a supported minor, one version at a time, or let the provider's release channel do it.",
          targets: "declaration",
        },
        {
          id: "raise-nodes",
          title: "Raise the nodes",
          instructions: "Raise every node's kubelet to a version compatible with the new control plane.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new versions deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
  },
  {
    id: "kubernetes.release.end-of-life-1.31",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes",
    vers: "vers:semver/>=1.31.0|<1.32.0",
    event: "end-of-life",
    title: "Kubernetes 1.31 is end-of-life",
    summary:
      "The Kubernetes release history lists Kubernetes 1.31 as end-of-life on 2025-11-11; the release no longer receives security updates or bug fixes.",
    severity: "high",
    replacement: "Kubernetes 1.34 or later",
    replacements: [
      {
        purl: "pkg:generic/kubernetes",
        name: "Kubernetes 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Use the latest 1.35 patch and respect supported upgrade steps. Kubernetes lists end of life on 2027-02-28.",
      },
    ],
    deadline: "2025-11-11",
    sources: [
      {
        title: "Kubernetes release history",
        url: "https://kubernetes.io/releases/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261017000000/https://kubernetes.io/releases/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "kubernetes-2",
    },
    migration: {
      constraints: [
        "Upstream Kubernetes maintains the three most recent minor releases, about twelve months of patch support each; managed providers (EKS, GKE, AKS) retire minors on their own calendars, often sooner.",
        "Kubernetes upgrades one minor version at a time, and the control plane must be raised before the kubelets that talk to it.",
        "Each minor crossed can remove served API versions; read the Kubernetes Deprecated API Migration Guide before upgrading.",
      ],
      steps: [
        {
          id: "raise-control-plane",
          title: "Raise the control plane",
          instructions:
            "Raise the control plane to a supported minor, one version at a time, or let the provider's release channel do it.",
          targets: "declaration",
        },
        {
          id: "raise-nodes",
          title: "Raise the nodes",
          instructions: "Raise every node's kubelet to a version compatible with the new control plane.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new versions deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
  },
  {
    id: "kubernetes.release.end-of-life-1.30",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes",
    vers: "vers:semver/>=1.30.0|<1.31.0",
    event: "end-of-life",
    title: "Kubernetes 1.30 is end-of-life",
    summary:
      "The Kubernetes release history lists Kubernetes 1.30 as end-of-life on 2025-07-15; the release no longer receives security updates or bug fixes.",
    severity: "high",
    replacement: "Kubernetes 1.34 or later",
    replacements: [
      {
        purl: "pkg:generic/kubernetes",
        name: "Kubernetes 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Use the latest 1.35 patch and respect supported upgrade steps. Kubernetes lists end of life on 2027-02-28.",
      },
    ],
    deadline: "2025-07-15",
    sources: [
      {
        title: "Kubernetes release history",
        url: "https://kubernetes.io/releases/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261017000000/https://kubernetes.io/releases/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "kubernetes-2",
    },
    migration: {
      constraints: [
        "Upstream Kubernetes maintains the three most recent minor releases, about twelve months of patch support each; managed providers (EKS, GKE, AKS) retire minors on their own calendars, often sooner.",
        "Kubernetes upgrades one minor version at a time, and the control plane must be raised before the kubelets that talk to it.",
        "Each minor crossed can remove served API versions; read the Kubernetes Deprecated API Migration Guide before upgrading.",
      ],
      steps: [
        {
          id: "raise-control-plane",
          title: "Raise the control plane",
          instructions:
            "Raise the control plane to a supported minor, one version at a time, or let the provider's release channel do it.",
          targets: "declaration",
        },
        {
          id: "raise-nodes",
          title: "Raise the nodes",
          instructions: "Raise every node's kubelet to a version compatible with the new control plane.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new versions deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
  },
  {
    id: "kubernetes.release.end-of-life-1.29",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes",
    vers: "vers:semver/>=1.29.0|<1.30.0",
    event: "end-of-life",
    title: "Kubernetes 1.29 is end-of-life",
    summary:
      "The Kubernetes release history lists Kubernetes 1.29 as end-of-life on 2025-02-28; the release no longer receives security updates or bug fixes.",
    severity: "high",
    replacement: "Kubernetes 1.34 or later",
    replacements: [
      {
        purl: "pkg:generic/kubernetes",
        name: "Kubernetes 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Use the latest 1.35 patch and respect supported upgrade steps. Kubernetes lists end of life on 2027-02-28.",
      },
    ],
    deadline: "2025-02-28",
    sources: [
      {
        title: "Kubernetes release history",
        url: "https://kubernetes.io/releases/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261017000000/https://kubernetes.io/releases/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "kubernetes-2",
    },
    migration: {
      constraints: [
        "Upstream Kubernetes maintains the three most recent minor releases, about twelve months of patch support each; managed providers (EKS, GKE, AKS) retire minors on their own calendars, often sooner.",
        "Kubernetes upgrades one minor version at a time, and the control plane must be raised before the kubelets that talk to it.",
        "Each minor crossed can remove served API versions; read the Kubernetes Deprecated API Migration Guide before upgrading.",
      ],
      steps: [
        {
          id: "raise-control-plane",
          title: "Raise the control plane",
          instructions:
            "Raise the control plane to a supported minor, one version at a time, or let the provider's release channel do it.",
          targets: "declaration",
        },
        {
          id: "raise-nodes",
          title: "Raise the nodes",
          instructions: "Raise every node's kubelet to a version compatible with the new control plane.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new versions deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
  },
  {
    id: "kubernetes.release.1.28-and-older",
    ecosystem: "kubernetes",
    purl: "pkg:generic/kubernetes",
    vers: "vers:semver/<1.29.0",
    event: "end-of-life",
    title: "Kubernetes 1.28 and older are end-of-life",
    summary:
      "Every Kubernetes minor before 1.29 has passed its published end-of-life date; the release history page archives these lines, and the kubernetes-2 importer drafts only the five newest ended ones, so this reviewed rule covers the rest. Managed providers retire minors on their own calendars; the EKS, GKE, and AKS rules cover those schedules.",
    severity: "high",
    replacement: "Kubernetes 1.34 or later",
    replacements: [
      {
        purl: "pkg:generic/kubernetes",
        name: "Kubernetes 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Use the latest 1.35 patch and respect supported upgrade steps. Kubernetes lists end of life on 2027-02-28.",
      },
    ],
    sources: [
      {
        title: "Kubernetes release history",
        url: "https://kubernetes.io/releases/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261101000000/https://kubernetes.io/releases/",
        archivedAt: "2026-11-01",
      },
    ],
    provenance: {
      observedAt: "2026-11-01",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Upstream Kubernetes maintains the three most recent minor releases, about twelve months of patch support each; managed providers (EKS, GKE, AKS) retire minors on their own calendars, often sooner.",
        "Kubernetes upgrades one minor version at a time, and the control plane must be raised before the kubelets that talk to it.",
        "Each minor crossed can remove served API versions; read the Kubernetes Deprecated API Migration Guide before upgrading.",
      ],
      steps: [
        {
          id: "raise-control-plane",
          title: "Raise the control plane",
          instructions:
            "Raise the control plane to a supported minor, one version at a time, or let the provider's release channel do it.",
          targets: "declaration",
        },
        {
          id: "raise-nodes",
          title: "Raise the nodes",
          instructions: "Raise every node's kubelet to a version compatible with the new control plane.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new versions deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
  },
  {
    id: "kubernetes.google-gke.1.33",
    ecosystem: "kubernetes",
    purl: "pkg:generic/google-gke",
    vers: "vers:semver/>=1.33.0|<1.34.0",
    event: "end-of-support",
    title: "GKE 1.33 cluster is past end of standard support",
    summary:
      "The GKE release schedule lists GKE 1.33 with end of standard support on 2026-08-12 and end of extended support on 2027-06-12. A cluster outside the Extended channel no longer receives patches for this minor version.",
    severity: "medium",
    replacement: "GKE 1.35 or later",
    replacements: [
      {
        purl: "pkg:generic/google-gke",
        name: "GKE 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Check supported upgrade steps and APIs before moving to this Kubernetes release.",
      },
    ],
    deadline: "2026-08-12",
    sources: [
      {
        title: "GKE versioning and support",
        url: "https://cloud.google.com/kubernetes-engine/versioning",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://cloud.google.com/kubernetes-engine/versioning",
        archivedAt: "2026-10-30",
      },
      {
        title: "GKE release schedule",
        url: "https://cloud.google.com/kubernetes-engine/docs/release-schedule",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://cloud.google.com/kubernetes-engine/docs/release-schedule",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "GKE upgrades one minor version at a time and may auto-upgrade a cluster whose version reaches end of support.",
        "Only a cluster in the Extended channel keeps receiving security patches past the end of standard support.",
        "Node pools and the control plane must be on compatible versions, so raise both in the same change.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the control-plane version",
          instructions:
            "Raise the cluster's Kubernetes version to a supported release, or let its release channel do it.",
          targets: "declaration",
        },
        {
          id: "raise-node-pools",
          title: "Raise the node pools",
          instructions: "Raise every node pool to a compatible version, or let the release channel manage it.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
  },
  {
    id: "kubernetes.google-gke.1.32",
    ecosystem: "kubernetes",
    purl: "pkg:generic/google-gke",
    vers: "vers:semver/>=1.32.0|<1.33.0",
    event: "end-of-support",
    title: "GKE 1.32 cluster is past end of standard support",
    summary:
      "The GKE release schedule lists GKE 1.32 with end of standard support on 2026-04-27 and end of extended support on 2027-02-11. A cluster outside the Extended channel no longer receives patches for this minor version.",
    severity: "medium",
    replacement: "GKE 1.35 or later",
    replacements: [
      {
        purl: "pkg:generic/google-gke",
        name: "GKE 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Check the provider’s regional availability and intermediate cluster upgrades.",
      },
    ],
    deadline: "2026-04-27",
    sources: [
      {
        title: "GKE versioning and support",
        url: "https://cloud.google.com/kubernetes-engine/versioning",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://cloud.google.com/kubernetes-engine/versioning",
        archivedAt: "2026-10-30",
      },
      {
        title: "GKE release schedule",
        url: "https://cloud.google.com/kubernetes-engine/docs/release-schedule",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://cloud.google.com/kubernetes-engine/docs/release-schedule",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "GKE upgrades one minor version at a time and may auto-upgrade a cluster whose version reaches end of support.",
        "Only a cluster in the Extended channel keeps receiving security patches past the end of standard support.",
        "Node pools and the control plane must be on compatible versions, so raise both in the same change.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the control-plane version",
          instructions:
            "Raise the cluster's Kubernetes version to a supported release, or let its release channel do it.",
          targets: "declaration",
        },
        {
          id: "raise-node-pools",
          title: "Raise the node pools",
          instructions: "Raise every node pool to a compatible version, or let the release channel manage it.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
  },
  {
    id: "kubernetes.google-gke.1.31",
    ecosystem: "kubernetes",
    purl: "pkg:generic/google-gke",
    vers: "vers:semver/>=1.31.0|<1.32.0",
    event: "end-of-life",
    title: "GKE 1.31 cluster is past end of extended support",
    summary:
      "The GKE release schedule lists GKE 1.31 with end of standard support on 2026-01-16 and end of extended support on 2026-10-22. GKE no longer provides patches for this minor version.",
    severity: "high",
    replacement: "GKE 1.35 or later",
    replacements: [
      {
        purl: "pkg:generic/google-gke",
        name: "GKE 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Check the provider’s regional availability and intermediate cluster upgrades.",
      },
    ],
    deadline: "2026-10-22",
    sources: [
      {
        title: "GKE versioning and support",
        url: "https://cloud.google.com/kubernetes-engine/versioning",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://cloud.google.com/kubernetes-engine/versioning",
        archivedAt: "2026-10-30",
      },
      {
        title: "GKE release schedule",
        url: "https://cloud.google.com/kubernetes-engine/docs/release-schedule",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://cloud.google.com/kubernetes-engine/docs/release-schedule",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "GKE upgrades one minor version at a time and may auto-upgrade a cluster whose version reaches end of support.",
        "Only a cluster in the Extended channel keeps receiving security patches past the end of standard support.",
        "Node pools and the control plane must be on compatible versions, so raise both in the same change.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the control-plane version",
          instructions:
            "Raise the cluster's Kubernetes version to a supported release, or let its release channel do it.",
          targets: "declaration",
        },
        {
          id: "raise-node-pools",
          title: "Raise the node pools",
          instructions: "Raise every node pool to a compatible version, or let the release channel manage it.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
  },
  {
    id: "kubernetes.google-gke.1.30",
    ecosystem: "kubernetes",
    purl: "pkg:generic/google-gke",
    vers: "vers:semver/>=1.30.0|<1.31.0",
    event: "end-of-life",
    title: "GKE 1.30 cluster is past end of extended support",
    summary:
      "The GKE release schedule lists GKE 1.30 with end of standard support on 2025-09-30 and end of extended support on 2026-07-30. GKE no longer provides patches for this minor version.",
    severity: "high",
    replacement: "GKE 1.35 or later",
    replacements: [
      {
        purl: "pkg:generic/google-gke",
        name: "GKE 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Check the provider’s regional availability and intermediate cluster upgrades.",
      },
    ],
    deadline: "2026-07-30",
    sources: [
      {
        title: "GKE versioning and support",
        url: "https://cloud.google.com/kubernetes-engine/versioning",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://cloud.google.com/kubernetes-engine/versioning",
        archivedAt: "2026-10-30",
      },
      {
        title: "GKE release schedule",
        url: "https://cloud.google.com/kubernetes-engine/docs/release-schedule",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://cloud.google.com/kubernetes-engine/docs/release-schedule",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "GKE upgrades one minor version at a time and may auto-upgrade a cluster whose version reaches end of support.",
        "Only a cluster in the Extended channel keeps receiving security patches past the end of standard support.",
        "Node pools and the control plane must be on compatible versions, so raise both in the same change.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the control-plane version",
          instructions:
            "Raise the cluster's Kubernetes version to a supported release, or let its release channel do it.",
          targets: "declaration",
        },
        {
          id: "raise-node-pools",
          title: "Raise the node pools",
          instructions: "Raise every node pool to a compatible version, or let the release channel manage it.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
  },
  {
    id: "kubernetes.google-gke.1.29-and-older",
    ecosystem: "kubernetes",
    purl: "pkg:generic/google-gke",
    vers: "vers:semver/<1.30.0",
    event: "end-of-life",
    title: "GKE 1.29 and earlier clusters are no longer supported",
    summary:
      "The GKE release schedule states that GKE 1.29 and earlier have reached end of support and are no longer supported.",
    severity: "high",
    replacement: "GKE 1.35 or later",
    replacements: [
      {
        purl: "pkg:generic/google-gke",
        name: "GKE 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Check the provider’s regional availability and intermediate cluster upgrades.",
      },
    ],
    sources: [
      {
        title: "GKE versioning and support",
        url: "https://cloud.google.com/kubernetes-engine/versioning",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://cloud.google.com/kubernetes-engine/versioning",
        archivedAt: "2026-10-30",
      },
      {
        title: "GKE release schedule",
        url: "https://cloud.google.com/kubernetes-engine/docs/release-schedule",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://cloud.google.com/kubernetes-engine/docs/release-schedule",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "GKE upgrades one minor version at a time and may auto-upgrade a cluster whose version reaches end of support.",
        "Only a cluster in the Extended channel keeps receiving security patches past the end of standard support.",
        "Node pools and the control plane must be on compatible versions, so raise both in the same change.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the control-plane version",
          instructions:
            "Raise the cluster's Kubernetes version to a supported release, or let its release channel do it.",
          targets: "declaration",
        },
        {
          id: "raise-node-pools",
          title: "Raise the node pools",
          instructions: "Raise every node pool to a compatible version, or let the release channel manage it.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
  },
  {
    id: "kubernetes.azure-aks.1-34",
    ecosystem: "kubernetes",
    purl: "pkg:generic/azure-aks",
    vers: "vers:semver/>=1.34.0|<1.35.0",
    event: "scheduled-end-of-life",
    title: "AKS 1.34 cluster is scheduled to leave its 12-month support window",
    summary:
      "AKS supports a generally available Kubernetes version for 12 months. The supported-versions page gives AKS 1.34 an end of life of 2026-11-30, with long-term support, which must be enabled for the cluster, ending on 2027-11-30.",
    severity: "low",
    replacement: "Azure Kubernetes Service 1.35 or later",
    replacements: [
      {
        purl: "pkg:generic/azure-aks",
        name: "Azure Kubernetes Service 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Check supported upgrade steps and APIs before moving to this Kubernetes release.",
      },
    ],
    sources: [
      {
        title: "Supported Kubernetes versions in Azure Kubernetes Service (AKS)",
        url: "https://learn.microsoft.com/en-us/azure/aks/supported-kubernetes-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261103000000/https://learn.microsoft.com/en-us/azure/aks/supported-kubernetes-versions",
        archivedAt: "2026-11-03",
      },
    ],
    provenance: {
      observedAt: "2026-11-03",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "AKS upgrades one minor version at a time and upgrades the control plane before the agent pools.",
        "Long-term support is opt-in per cluster; without it, a version stops receiving patches at the end of its 12-month support window.",
        "An agent pool cannot run a newer version than its control plane, so raise the control plane and the pools together.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the cluster version",
          instructions:
            "Run az aks upgrade with the version in the replacement to move the control plane, after checking the upgrade notes for every minor version crossed.",
          targets: "all",
        },
        {
          id: "raise-agent-pools",
          title: "Raise the agent pools",
          instructions:
            "Run az aks nodepool upgrade for each agent pool so every pool reports the new orchestrator version.",
          targets: "all",
        },
        {
          id: "align-cluster-declaration",
          title: "Align the cluster declaration",
          instructions:
            "Set kubernetes_version and each node pool orchestrator_version in the Terraform, Bicep, or Azure Resource Manager definition of the cluster to the same replacement version.",
          targets: "declaration",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions in manifests and Helm charts before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
    deadline: "2026-11-30",
  },
  {
    id: "kubernetes.azure-aks.1-33",
    ecosystem: "kubernetes",
    purl: "pkg:generic/azure-aks",
    vers: "vers:semver/>=1.33.0|<1.34.0",
    event: "end-of-support",
    title: "AKS 1.33 cluster is past its 12-month support window",
    summary:
      "AKS 1.33 reached the end of its 12-month support window on 2026-07-31. Long-term support, which must be enabled for a cluster, ends on 2027-07-31.",
    severity: "medium",
    replacement: "Azure Kubernetes Service 1.35 or later",
    replacements: [
      {
        purl: "pkg:generic/azure-aks",
        name: "Azure Kubernetes Service 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Check the provider’s regional availability and intermediate cluster upgrades.",
      },
    ],
    sources: [
      {
        title: "Supported Kubernetes versions in Azure Kubernetes Service (AKS)",
        url: "https://learn.microsoft.com/en-us/azure/aks/supported-kubernetes-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261103000000/https://learn.microsoft.com/en-us/azure/aks/supported-kubernetes-versions",
        archivedAt: "2026-11-03",
      },
    ],
    provenance: {
      observedAt: "2026-11-03",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "AKS upgrades one minor version at a time and upgrades the control plane before the agent pools.",
        "Long-term support is opt-in per cluster; without it, a version stops receiving patches at the end of its 12-month support window.",
        "An agent pool cannot run a newer version than its control plane, so raise the control plane and the pools together.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the cluster version",
          instructions:
            "Run az aks upgrade with the version in the replacement to move the control plane, after checking the upgrade notes for every minor version crossed.",
          targets: "all",
        },
        {
          id: "raise-agent-pools",
          title: "Raise the agent pools",
          instructions:
            "Run az aks nodepool upgrade for each agent pool so every pool reports the new orchestrator version.",
          targets: "all",
        },
        {
          id: "align-cluster-declaration",
          title: "Align the cluster declaration",
          instructions:
            "Set kubernetes_version and each node pool orchestrator_version in the Terraform, Bicep, or Azure Resource Manager definition of the cluster to the same replacement version.",
          targets: "declaration",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions in manifests and Helm charts before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
    deadline: "2026-07-31",
  },
  {
    id: "kubernetes.azure-aks.1-32",
    ecosystem: "kubernetes",
    purl: "pkg:generic/azure-aks",
    vers: "vers:semver/>=1.32.0|<1.33.0",
    event: "end-of-support",
    title: "AKS 1.32 cluster is past its 12-month support window",
    summary:
      "AKS 1.32 reached the end of its 12-month support window on 2026-03-31. Long-term support, which must be enabled for a cluster, ends on 2027-03-31.",
    severity: "medium",
    replacement: "Azure Kubernetes Service 1.35 or later",
    replacements: [
      {
        purl: "pkg:generic/azure-aks",
        name: "Azure Kubernetes Service 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Check the provider’s regional availability and intermediate cluster upgrades.",
      },
    ],
    sources: [
      {
        title: "Supported Kubernetes versions in Azure Kubernetes Service (AKS)",
        url: "https://learn.microsoft.com/en-us/azure/aks/supported-kubernetes-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261103000000/https://learn.microsoft.com/en-us/azure/aks/supported-kubernetes-versions",
        archivedAt: "2026-11-03",
      },
    ],
    provenance: {
      observedAt: "2026-11-03",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "AKS upgrades one minor version at a time and upgrades the control plane before the agent pools.",
        "Long-term support is opt-in per cluster; without it, a version stops receiving patches at the end of its 12-month support window.",
        "An agent pool cannot run a newer version than its control plane, so raise the control plane and the pools together.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the cluster version",
          instructions:
            "Run az aks upgrade with the version in the replacement to move the control plane, after checking the upgrade notes for every minor version crossed.",
          targets: "all",
        },
        {
          id: "raise-agent-pools",
          title: "Raise the agent pools",
          instructions:
            "Run az aks nodepool upgrade for each agent pool so every pool reports the new orchestrator version.",
          targets: "all",
        },
        {
          id: "align-cluster-declaration",
          title: "Align the cluster declaration",
          instructions:
            "Set kubernetes_version and each node pool orchestrator_version in the Terraform, Bicep, or Azure Resource Manager definition of the cluster to the same replacement version.",
          targets: "declaration",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions in manifests and Helm charts before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
    deadline: "2026-03-31",
  },
  {
    id: "kubernetes.azure-aks.1-31",
    ecosystem: "kubernetes",
    purl: "pkg:generic/azure-aks",
    vers: "vers:semver/>=1.31.0|<1.32.0",
    event: "end-of-support",
    title: "AKS 1.31 cluster is past its 12-month support window",
    summary:
      "AKS 1.31 reached the end of its 12-month support window on 2025-11-01. Long-term support, which must be enabled for a cluster, ends on 2026-11-30.",
    severity: "medium",
    replacement: "Azure Kubernetes Service 1.35 or later",
    replacements: [
      {
        purl: "pkg:generic/azure-aks",
        name: "Azure Kubernetes Service 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Check the provider’s regional availability and intermediate cluster upgrades.",
      },
    ],
    sources: [
      {
        title: "Supported Kubernetes versions in Azure Kubernetes Service (AKS)",
        url: "https://learn.microsoft.com/en-us/azure/aks/supported-kubernetes-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261103000000/https://learn.microsoft.com/en-us/azure/aks/supported-kubernetes-versions",
        archivedAt: "2026-11-03",
      },
    ],
    provenance: {
      observedAt: "2026-11-03",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "AKS upgrades one minor version at a time and upgrades the control plane before the agent pools.",
        "Long-term support is opt-in per cluster; without it, a version stops receiving patches at the end of its 12-month support window.",
        "An agent pool cannot run a newer version than its control plane, so raise the control plane and the pools together.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the cluster version",
          instructions:
            "Run az aks upgrade with the version in the replacement to move the control plane, after checking the upgrade notes for every minor version crossed.",
          targets: "all",
        },
        {
          id: "raise-agent-pools",
          title: "Raise the agent pools",
          instructions:
            "Run az aks nodepool upgrade for each agent pool so every pool reports the new orchestrator version.",
          targets: "all",
        },
        {
          id: "align-cluster-declaration",
          title: "Align the cluster declaration",
          instructions:
            "Set kubernetes_version and each node pool orchestrator_version in the Terraform, Bicep, or Azure Resource Manager definition of the cluster to the same replacement version.",
          targets: "declaration",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions in manifests and Helm charts before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
    deadline: "2025-11-01",
  },
  {
    id: "kubernetes.azure-aks.1-30",
    ecosystem: "kubernetes",
    purl: "pkg:generic/azure-aks",
    vers: "vers:semver/>=1.30.0|<1.31.0",
    event: "end-of-life",
    title: "AKS 1.30 cluster is past long-term support",
    summary:
      "AKS 1.30 reached the end of its 12-month support window on 2025-08-22 and the end of long-term support on 2026-07-31. AKS no longer provides patches for this version.",
    severity: "high",
    replacement: "Azure Kubernetes Service 1.35 or later",
    replacements: [
      {
        purl: "pkg:generic/azure-aks",
        name: "Azure Kubernetes Service 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Check the provider’s regional availability and intermediate cluster upgrades.",
      },
    ],
    sources: [
      {
        title: "Supported Kubernetes versions in Azure Kubernetes Service (AKS)",
        url: "https://learn.microsoft.com/en-us/azure/aks/supported-kubernetes-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261103000000/https://learn.microsoft.com/en-us/azure/aks/supported-kubernetes-versions",
        archivedAt: "2026-11-03",
      },
    ],
    provenance: {
      observedAt: "2026-11-03",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "AKS upgrades one minor version at a time and upgrades the control plane before the agent pools.",
        "Long-term support is opt-in per cluster; without it, a version stops receiving patches at the end of its 12-month support window.",
        "An agent pool cannot run a newer version than its control plane, so raise the control plane and the pools together.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the cluster version",
          instructions:
            "Run az aks upgrade with the version in the replacement to move the control plane, after checking the upgrade notes for every minor version crossed.",
          targets: "all",
        },
        {
          id: "raise-agent-pools",
          title: "Raise the agent pools",
          instructions:
            "Run az aks nodepool upgrade for each agent pool so every pool reports the new orchestrator version.",
          targets: "all",
        },
        {
          id: "align-cluster-declaration",
          title: "Align the cluster declaration",
          instructions:
            "Set kubernetes_version and each node pool orchestrator_version in the Terraform, Bicep, or Azure Resource Manager definition of the cluster to the same replacement version.",
          targets: "declaration",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions in manifests and Helm charts before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
    deadline: "2026-07-31",
  },
  {
    id: "kubernetes.azure-aks.1-29",
    ecosystem: "kubernetes",
    purl: "pkg:generic/azure-aks",
    vers: "vers:semver/>=1.29.0|<1.30.0",
    event: "end-of-life",
    title: "AKS 1.29 cluster is past long-term support",
    summary:
      "AKS 1.29 reached the end of its 12-month support window on 2025-03-31 and the end of long-term support on 2026-04-30. AKS no longer provides patches for this version.",
    severity: "high",
    replacement: "Azure Kubernetes Service 1.35 or later",
    replacements: [
      {
        purl: "pkg:generic/azure-aks",
        name: "Azure Kubernetes Service 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Check the provider’s regional availability and intermediate cluster upgrades.",
      },
    ],
    sources: [
      {
        title: "Supported Kubernetes versions in Azure Kubernetes Service (AKS)",
        url: "https://learn.microsoft.com/en-us/azure/aks/supported-kubernetes-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261103000000/https://learn.microsoft.com/en-us/azure/aks/supported-kubernetes-versions",
        archivedAt: "2026-11-03",
      },
    ],
    provenance: {
      observedAt: "2026-11-03",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "AKS upgrades one minor version at a time and upgrades the control plane before the agent pools.",
        "Long-term support is opt-in per cluster; without it, a version stops receiving patches at the end of its 12-month support window.",
        "An agent pool cannot run a newer version than its control plane, so raise the control plane and the pools together.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the cluster version",
          instructions:
            "Run az aks upgrade with the version in the replacement to move the control plane, after checking the upgrade notes for every minor version crossed.",
          targets: "all",
        },
        {
          id: "raise-agent-pools",
          title: "Raise the agent pools",
          instructions:
            "Run az aks nodepool upgrade for each agent pool so every pool reports the new orchestrator version.",
          targets: "all",
        },
        {
          id: "align-cluster-declaration",
          title: "Align the cluster declaration",
          instructions:
            "Set kubernetes_version and each node pool orchestrator_version in the Terraform, Bicep, or Azure Resource Manager definition of the cluster to the same replacement version.",
          targets: "declaration",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions in manifests and Helm charts before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
    deadline: "2026-04-30",
  },
  {
    id: "kubernetes.azure-aks.1-28-and-older",
    ecosystem: "kubernetes",
    purl: "pkg:generic/azure-aks",
    vers: "vers:semver/<1.29.0",
    event: "end-of-life",
    title: "AKS 1.28 and earlier clusters are no longer supported",
    summary:
      "AKS supports a generally available Kubernetes version for 12 months, with opt-in long-term support beyond that. Versions before 1.29 are no longer listed on the AKS supported-versions page and are past both windows.",
    severity: "high",
    replacement: "Azure Kubernetes Service 1.35 or later",
    replacements: [
      {
        purl: "pkg:generic/azure-aks",
        name: "Azure Kubernetes Service 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Check the provider’s regional availability and intermediate cluster upgrades.",
      },
    ],
    sources: [
      {
        title: "Supported Kubernetes versions in Azure Kubernetes Service (AKS)",
        url: "https://learn.microsoft.com/en-us/azure/aks/supported-kubernetes-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261103000000/https://learn.microsoft.com/en-us/azure/aks/supported-kubernetes-versions",
        archivedAt: "2026-11-03",
      },
    ],
    provenance: {
      observedAt: "2026-11-03",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "AKS upgrades one minor version at a time and upgrades the control plane before the agent pools.",
        "Long-term support is opt-in per cluster; without it, a version stops receiving patches at the end of its 12-month support window.",
        "An agent pool cannot run a newer version than its control plane, so raise the control plane and the pools together.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the cluster version",
          instructions:
            "Run az aks upgrade with the version in the replacement to move the control plane, after checking the upgrade notes for every minor version crossed.",
          targets: "all",
        },
        {
          id: "raise-agent-pools",
          title: "Raise the agent pools",
          instructions:
            "Run az aks nodepool upgrade for each agent pool so every pool reports the new orchestrator version.",
          targets: "all",
        },
        {
          id: "align-cluster-declaration",
          title: "Align the cluster declaration",
          instructions:
            "Set kubernetes_version and each node pool orchestrator_version in the Terraform, Bicep, or Azure Resource Manager definition of the cluster to the same replacement version.",
          targets: "declaration",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions in manifests and Helm charts before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server and kubectl agree on the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a compatible version." },
      ],
    },
  },
  {
    id: "kubernetes.amazon-eks.1-36",
    ecosystem: "kubernetes",
    purl: "pkg:generic/amazon-eks",
    vers: "vers:semver/>=1.36.0|<1.37.0",
    event: "scheduled-end-of-life",
    title: "EKS 1.36 cluster is scheduled to leave standard support",
    summary:
      "The Amazon EKS release calendar gives 1.36 end of standard support on 2027-08-02 and end of extended support on 2028-08-02. A cluster past end of standard support is billed at the extended-support rate for every hour it stays on 1.36.",
    severity: "low",
    replacement: "Amazon EKS 1.37 or later",
    replacements: [
      {
        purl: "pkg:generic/amazon-eks",
        name: "Amazon EKS 1.37",
        kind: "upgrade",
        vers: "vers:semver/>=1.37.0|<1.38.0",
        note: "Check supported upgrade steps and APIs before moving to this Kubernetes release.",
      },
    ],
    deadline: "2027-08-02",
    sources: [
      {
        title: "Amazon EKS: Understand the Kubernetes version lifecycle",
        url: "https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261103000000/https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html",
        archivedAt: "2026-11-03",
      },
    ],
    provenance: {
      observedAt: "2026-11-03",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Amazon EKS upgrades one minor version at a time, so cross each intervening minor version and read its upgrade notes before applying the next one.",
        "A control plane and its node groups upgrade separately: raise the control plane first, then every node group and every add-on that pins a Kubernetes version.",
        "Managed node groups and self-managed nodes do not follow a control-plane upgrade, so a node group left behind keeps running the older release line.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the control-plane version",
          instructions:
            "Run aws eks update-cluster-version with the version in the replacement, or set version and spec.version in the CloudFormation, Terraform, or eksctl declaration of the cluster, and confirm the result with aws eks describe-cluster.",
          targets: "declaration",
        },
        {
          id: "raise-node-groups",
          title: "Raise the node groups",
          instructions:
            "Run aws eks update-nodegroup-version for each managed node group, and replace the Amazon EKS optimized AMI in the launch template of each self-managed group so its nodes roll onto the new version.",
          targets: "all",
        },
        {
          id: "update-versioned-addons",
          title: "Update the add-ons that pin a version",
          instructions:
            "Set kube-proxy, Amazon VPC CNI, and CoreDNS to the version Amazon EKS recommends for the new cluster version, and check any other add-on that declares a Kubernetes version.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions in manifests and Helm charts before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server reports the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a kubelet of the new version." },
        {
          command: "kubeconform -strict -summary .",
          purpose: "Confirm the manifests still validate against the new API versions.",
        },
      ],
    },
  },
  {
    id: "kubernetes.amazon-eks.1-35",
    ecosystem: "kubernetes",
    purl: "pkg:generic/amazon-eks",
    vers: "vers:semver/>=1.35.0|<1.36.0",
    event: "scheduled-end-of-life",
    title: "EKS 1.35 cluster is scheduled to leave standard support",
    summary:
      "The Amazon EKS release calendar gives 1.35 end of standard support on 2027-03-27 and end of extended support on 2028-03-27. A cluster past end of standard support is billed at the extended-support rate for every hour it stays on 1.35.",
    severity: "low",
    replacement: "Amazon EKS 1.36 or later",
    replacements: [
      {
        purl: "pkg:generic/amazon-eks",
        name: "Amazon EKS 1.36",
        kind: "upgrade",
        vers: "vers:semver/>=1.36.0|<1.37.0",
        note: "Check supported upgrade steps and APIs before moving to this Kubernetes release.",
      },
    ],
    deadline: "2027-03-27",
    sources: [
      {
        title: "Amazon EKS: Understand the Kubernetes version lifecycle",
        url: "https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261103000000/https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html",
        archivedAt: "2026-11-03",
      },
    ],
    provenance: {
      observedAt: "2026-11-03",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Amazon EKS upgrades one minor version at a time, so cross each intervening minor version and read its upgrade notes before applying the next one.",
        "A control plane and its node groups upgrade separately: raise the control plane first, then every node group and every add-on that pins a Kubernetes version.",
        "Managed node groups and self-managed nodes do not follow a control-plane upgrade, so a node group left behind keeps running the older release line.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the control-plane version",
          instructions:
            "Run aws eks update-cluster-version with the version in the replacement, or set version and spec.version in the CloudFormation, Terraform, or eksctl declaration of the cluster, and confirm the result with aws eks describe-cluster.",
          targets: "declaration",
        },
        {
          id: "raise-node-groups",
          title: "Raise the node groups",
          instructions:
            "Run aws eks update-nodegroup-version for each managed node group, and replace the Amazon EKS optimized AMI in the launch template of each self-managed group so its nodes roll onto the new version.",
          targets: "all",
        },
        {
          id: "update-versioned-addons",
          title: "Update the add-ons that pin a version",
          instructions:
            "Set kube-proxy, Amazon VPC CNI, and CoreDNS to the version Amazon EKS recommends for the new cluster version, and check any other add-on that declares a Kubernetes version.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions in manifests and Helm charts before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server reports the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a kubelet of the new version." },
        {
          command: "kubeconform -strict -summary .",
          purpose: "Confirm the manifests still validate against the new API versions.",
        },
      ],
    },
  },
  {
    id: "kubernetes.amazon-eks.1-34",
    ecosystem: "kubernetes",
    purl: "pkg:generic/amazon-eks",
    vers: "vers:semver/>=1.34.0|<1.35.0",
    event: "scheduled-end-of-life",
    title: "EKS 1.34 cluster is scheduled to leave standard support",
    summary:
      "The Amazon EKS release calendar gives 1.34 end of standard support on 2026-12-02 and end of extended support on 2027-12-02. A cluster past end of standard support is billed at the extended-support rate for every hour it stays on 1.34.",
    severity: "low",
    replacement: "Amazon EKS 1.35 or later",
    replacements: [
      {
        purl: "pkg:generic/amazon-eks",
        name: "Amazon EKS 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Check supported upgrade steps and APIs before moving to this Kubernetes release.",
      },
    ],
    deadline: "2026-12-02",
    sources: [
      {
        title: "Amazon EKS: Understand the Kubernetes version lifecycle",
        url: "https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261103000000/https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html",
        archivedAt: "2026-11-03",
      },
    ],
    provenance: {
      observedAt: "2026-11-03",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Amazon EKS upgrades one minor version at a time, so cross each intervening minor version and read its upgrade notes before applying the next one.",
        "A control plane and its node groups upgrade separately: raise the control plane first, then every node group and every add-on that pins a Kubernetes version.",
        "Managed node groups and self-managed nodes do not follow a control-plane upgrade, so a node group left behind keeps running the older release line.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the control-plane version",
          instructions:
            "Run aws eks update-cluster-version with the version in the replacement, or set version and spec.version in the CloudFormation, Terraform, or eksctl declaration of the cluster, and confirm the result with aws eks describe-cluster.",
          targets: "declaration",
        },
        {
          id: "raise-node-groups",
          title: "Raise the node groups",
          instructions:
            "Run aws eks update-nodegroup-version for each managed node group, and replace the Amazon EKS optimized AMI in the launch template of each self-managed group so its nodes roll onto the new version.",
          targets: "all",
        },
        {
          id: "update-versioned-addons",
          title: "Update the add-ons that pin a version",
          instructions:
            "Set kube-proxy, Amazon VPC CNI, and CoreDNS to the version Amazon EKS recommends for the new cluster version, and check any other add-on that declares a Kubernetes version.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions in manifests and Helm charts before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server reports the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a kubelet of the new version." },
        {
          command: "kubeconform -strict -summary .",
          purpose: "Confirm the manifests still validate against the new API versions.",
        },
      ],
    },
  },
  {
    id: "kubernetes.amazon-eks.1-33",
    ecosystem: "kubernetes",
    purl: "pkg:generic/amazon-eks",
    vers: "vers:semver/>=1.33.0|<1.34.0",
    event: "end-of-support",
    title: "EKS 1.33 cluster is past end of standard support",
    summary:
      "The Amazon EKS release calendar gives 1.33 end of standard support on 2026-07-29 and end of extended support on 2027-07-29. The cluster now receives patches only while extended support is enabled, and pays the extended-support rate per cluster hour.",
    severity: "medium",
    replacement: "Amazon EKS 1.35 or later",
    replacements: [
      {
        purl: "pkg:generic/amazon-eks",
        name: "Amazon EKS 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Check the provider’s regional availability and intermediate cluster upgrades.",
      },
    ],
    deadline: "2026-07-29",
    sources: [
      {
        title: "Amazon EKS: Understand the Kubernetes version lifecycle",
        url: "https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261103000000/https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html",
        archivedAt: "2026-11-03",
      },
    ],
    provenance: {
      observedAt: "2026-11-03",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Amazon EKS upgrades one minor version at a time, so cross each intervening minor version and read its upgrade notes before applying the next one.",
        "A control plane and its node groups upgrade separately: raise the control plane first, then every node group and every add-on that pins a Kubernetes version.",
        "Managed node groups and self-managed nodes do not follow a control-plane upgrade, so a node group left behind keeps running the older release line.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the control-plane version",
          instructions:
            "Run aws eks update-cluster-version with the version in the replacement, or set version and spec.version in the CloudFormation, Terraform, or eksctl declaration of the cluster, and confirm the result with aws eks describe-cluster.",
          targets: "declaration",
        },
        {
          id: "raise-node-groups",
          title: "Raise the node groups",
          instructions:
            "Run aws eks update-nodegroup-version for each managed node group, and replace the Amazon EKS optimized AMI in the launch template of each self-managed group so its nodes roll onto the new version.",
          targets: "all",
        },
        {
          id: "update-versioned-addons",
          title: "Update the add-ons that pin a version",
          instructions:
            "Set kube-proxy, Amazon VPC CNI, and CoreDNS to the version Amazon EKS recommends for the new cluster version, and check any other add-on that declares a Kubernetes version.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions in manifests and Helm charts before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server reports the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a kubelet of the new version." },
        {
          command: "kubeconform -strict -summary .",
          purpose: "Confirm the manifests still validate against the new API versions.",
        },
      ],
    },
  },
  {
    id: "kubernetes.amazon-eks.1-32",
    ecosystem: "kubernetes",
    purl: "pkg:generic/amazon-eks",
    vers: "vers:semver/>=1.32.0|<1.33.0",
    event: "end-of-support",
    title: "EKS 1.32 cluster is past end of standard support",
    summary:
      "The Amazon EKS release calendar gives 1.32 end of standard support on 2026-03-23 and end of extended support on 2027-03-23. The cluster now receives patches only while extended support is enabled, and pays the extended-support rate per cluster hour.",
    severity: "medium",
    replacement: "Amazon EKS 1.35 or later",
    replacements: [
      {
        purl: "pkg:generic/amazon-eks",
        name: "Amazon EKS 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Check the provider’s regional availability and intermediate cluster upgrades.",
      },
    ],
    deadline: "2026-03-23",
    sources: [
      {
        title: "Amazon EKS: Understand the Kubernetes version lifecycle",
        url: "https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261103000000/https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html",
        archivedAt: "2026-11-03",
      },
    ],
    provenance: {
      observedAt: "2026-11-03",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Amazon EKS upgrades one minor version at a time, so cross each intervening minor version and read its upgrade notes before applying the next one.",
        "A control plane and its node groups upgrade separately: raise the control plane first, then every node group and every add-on that pins a Kubernetes version.",
        "Managed node groups and self-managed nodes do not follow a control-plane upgrade, so a node group left behind keeps running the older release line.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the control-plane version",
          instructions:
            "Run aws eks update-cluster-version with the version in the replacement, or set version and spec.version in the CloudFormation, Terraform, or eksctl declaration of the cluster, and confirm the result with aws eks describe-cluster.",
          targets: "declaration",
        },
        {
          id: "raise-node-groups",
          title: "Raise the node groups",
          instructions:
            "Run aws eks update-nodegroup-version for each managed node group, and replace the Amazon EKS optimized AMI in the launch template of each self-managed group so its nodes roll onto the new version.",
          targets: "all",
        },
        {
          id: "update-versioned-addons",
          title: "Update the add-ons that pin a version",
          instructions:
            "Set kube-proxy, Amazon VPC CNI, and CoreDNS to the version Amazon EKS recommends for the new cluster version, and check any other add-on that declares a Kubernetes version.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions in manifests and Helm charts before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server reports the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a kubelet of the new version." },
        {
          command: "kubeconform -strict -summary .",
          purpose: "Confirm the manifests still validate against the new API versions.",
        },
      ],
    },
  },
  {
    id: "kubernetes.amazon-eks.1-31",
    ecosystem: "kubernetes",
    purl: "pkg:generic/amazon-eks",
    vers: "vers:semver/>=1.31.0|<1.32.0",
    event: "end-of-support",
    title: "EKS 1.31 cluster is past end of standard support",
    summary:
      "The Amazon EKS release calendar gives 1.31 end of standard support on 2025-11-26 and end of extended support on 2026-11-26. The cluster now receives patches only while extended support is enabled, and pays the extended-support rate per cluster hour.",
    severity: "medium",
    replacement: "Amazon EKS 1.35 or later",
    replacements: [
      {
        purl: "pkg:generic/amazon-eks",
        name: "Amazon EKS 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Check the provider’s regional availability and intermediate cluster upgrades.",
      },
    ],
    deadline: "2025-11-26",
    sources: [
      {
        title: "Amazon EKS: Understand the Kubernetes version lifecycle",
        url: "https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261103000000/https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html",
        archivedAt: "2026-11-03",
      },
    ],
    provenance: {
      observedAt: "2026-11-03",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Amazon EKS upgrades one minor version at a time, so cross each intervening minor version and read its upgrade notes before applying the next one.",
        "A control plane and its node groups upgrade separately: raise the control plane first, then every node group and every add-on that pins a Kubernetes version.",
        "Managed node groups and self-managed nodes do not follow a control-plane upgrade, so a node group left behind keeps running the older release line.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the control-plane version",
          instructions:
            "Run aws eks update-cluster-version with the version in the replacement, or set version and spec.version in the CloudFormation, Terraform, or eksctl declaration of the cluster, and confirm the result with aws eks describe-cluster.",
          targets: "declaration",
        },
        {
          id: "raise-node-groups",
          title: "Raise the node groups",
          instructions:
            "Run aws eks update-nodegroup-version for each managed node group, and replace the Amazon EKS optimized AMI in the launch template of each self-managed group so its nodes roll onto the new version.",
          targets: "all",
        },
        {
          id: "update-versioned-addons",
          title: "Update the add-ons that pin a version",
          instructions:
            "Set kube-proxy, Amazon VPC CNI, and CoreDNS to the version Amazon EKS recommends for the new cluster version, and check any other add-on that declares a Kubernetes version.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions in manifests and Helm charts before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server reports the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a kubelet of the new version." },
        {
          command: "kubeconform -strict -summary .",
          purpose: "Confirm the manifests still validate against the new API versions.",
        },
      ],
    },
  },
  {
    id: "kubernetes.amazon-eks.1-30-and-older",
    ecosystem: "kubernetes",
    purl: "pkg:generic/amazon-eks",
    vers: "vers:semver/<1.31.0",
    event: "end-of-life",
    title: "EKS 1.30 and earlier clusters are past end of extended support",
    summary:
      "The Amazon EKS release calendar no longer lists 1.30 or earlier: each passed its end of extended support, after which Amazon EKS upgrades the control plane on its own to the oldest version still in extended support. The calendar gives no date for these releases, so this rule carries none.",
    severity: "high",
    replacement: "Amazon EKS 1.35 or later",
    replacements: [
      {
        purl: "pkg:generic/amazon-eks",
        name: "Amazon EKS 1.35",
        kind: "upgrade",
        vers: "vers:semver/>=1.35.0|<1.36.0",
        note: "Check the provider’s regional availability and intermediate cluster upgrades.",
      },
    ],
    sources: [
      {
        title: "Amazon EKS: Understand the Kubernetes version lifecycle",
        url: "https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261103000000/https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html",
        archivedAt: "2026-11-03",
      },
    ],
    provenance: {
      observedAt: "2026-11-03",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Amazon EKS upgrades one minor version at a time, so cross each intervening minor version and read its upgrade notes before applying the next one.",
        "A control plane and its node groups upgrade separately: raise the control plane first, then every node group and every add-on that pins a Kubernetes version.",
        "Managed node groups and self-managed nodes do not follow a control-plane upgrade, so a node group left behind keeps running the older release line.",
      ],
      steps: [
        {
          id: "raise-cluster-version",
          title: "Raise the control-plane version",
          instructions:
            "Run aws eks update-cluster-version with the version in the replacement, or set version and spec.version in the CloudFormation, Terraform, or eksctl declaration of the cluster, and confirm the result with aws eks describe-cluster.",
          targets: "declaration",
        },
        {
          id: "raise-node-groups",
          title: "Raise the node groups",
          instructions:
            "Run aws eks update-nodegroup-version for each managed node group, and replace the Amazon EKS optimized AMI in the launch template of each self-managed group so its nodes roll onto the new version.",
          targets: "all",
        },
        {
          id: "update-versioned-addons",
          title: "Update the add-ons that pin a version",
          instructions:
            "Set kube-proxy, Amazon VPC CNI, and CoreDNS to the version Amazon EKS recommends for the new cluster version, and check any other add-on that declares a Kubernetes version.",
          targets: "all",
        },
        {
          id: "review-removed-apis",
          title: "Remove APIs the new version deleted",
          instructions:
            "Read the Kubernetes deprecation guide for every minor version crossed and replace removed API versions in manifests and Helm charts before applying.",
          targets: "all",
        },
      ],
      verification: [
        { command: "kubectl version", purpose: "Confirm the API server reports the new version." },
        { command: "kubectl get nodes -o wide", purpose: "Confirm every node runs a kubelet of the new version." },
        {
          command: "kubeconform -strict -summary .",
          purpose: "Confirm the manifests still validate against the new API versions.",
        },
      ],
    },
  },
] as const;

export const data: RegistryV2 = {
  schemaVersion: "ebb.registry.v2",
  ecosystem: "kubernetes",

  rules: [...rules],
};

export default rules;
