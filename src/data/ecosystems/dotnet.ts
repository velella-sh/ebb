// Generated file - do not edit directly. Run npm run build:ecosystems.
import type { RegistryV2, RegistryV2Rule } from "../../registry.js";

export const ecosystem = "dotnet" as const;

export const rules: readonly RegistryV2Rule[] = [
  {
    id: "dotnet.runtime.end-of-support-11.0",
    ecosystem: "dotnet",
    purl: "pkg:generic/dotnet",
    vers: "vers:semver/>=11.0.0|<11.1.0",
    event: "scheduled-end-of-life",
    title: ".NET 11 reaches end of support on 2028-11-14",
    summary:
      ".NET 11 (Standard Term Support) is scheduled to reach end of support on 2028-11-14 per the official .NET support policy. Microsoft will stop shipping security and quality fixes for that line after that date.",
    severity: "low",
    replacement: ".NET 10 (LTS), or the newest supported LTS release",
    deadline: "2028-11-14",
    sources: [
      {
        title: ".NET and .NET Core official support policy",
        url: "https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        accessedAt: "2026-11-15",
      },
    ],
    provenance: { observedAt: "2026-11-15", reviewedAt: "2026-11-15", reviewer: "unreviewed", method: "manual" },
    migration: {
      constraints: [
        "Move the project files, global.json, CI images, and container base images to the same release line; a mix hides the old runtime.",
        "Read the breaking-changes list of each release between the old and new line before raising the target.",
        "This line is still supported today; the rule is a warning ahead of the announced date, so plan the move before it.",
      ],
      steps: [
        {
          id: "raise-target-framework",
          title: "Raise the target framework",
          instructions:
            "Change the reported TargetFramework (or TargetFrameworks entry) from the 11.0 line to a supported LTS line (see the replacement), for example net10.0.",
          targets: "declaration",
        },
        {
          id: "raise-sdk-pin",
          title: "Raise the SDK pin",
          instructions:
            "Update the sdk version in global.json to an SDK of the same supported line, or remove the pin if the repository does not need one.",
          targets: "all",
        },
        {
          id: "align-ci-and-images",
          title: "Align CI and container images",
          instructions:
            "Update setup-dotnet versions in CI and the mcr.microsoft.com/dotnet images in Dockerfiles to the new line.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "dotnet --list-sdks && dotnet --list-runtimes",
          purpose: "Confirm the SDK and runtime in use are the intended supported release.",
        },
        { command: "dotnet build && dotnet test", purpose: "Build and test every project on the new target." },
      ],
    },
  },
  {
    id: "dotnet.runtime.end-of-support-10.0",
    ecosystem: "dotnet",
    purl: "pkg:generic/dotnet",
    vers: "vers:semver/>=10.0.0|<10.1.0",
    event: "scheduled-end-of-life",
    title: ".NET 10 reaches end of support on 2028-11-14",
    summary:
      ".NET 10 (Long Term Support) is scheduled to reach end of support on 2028-11-14 per the official .NET support policy. Microsoft will stop shipping security and quality fixes for that line after that date.",
    severity: "low",
    replacement: ".NET 10 (LTS), or the newest supported LTS release",
    deadline: "2028-11-14",
    sources: [
      {
        title: ".NET and .NET Core official support policy",
        url: "https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        accessedAt: "2026-11-15",
      },
    ],
    provenance: { observedAt: "2026-11-15", reviewedAt: "2026-11-15", reviewer: "unreviewed", method: "manual" },
    migration: {
      constraints: [
        "Move the project files, global.json, CI images, and container base images to the same release line; a mix hides the old runtime.",
        "Read the breaking-changes list of each release between the old and new line before raising the target.",
        "This line is still supported today; the rule is a warning ahead of the announced date, so plan the move before it.",
      ],
      steps: [
        {
          id: "raise-target-framework",
          title: "Raise the target framework",
          instructions:
            "Change the reported TargetFramework (or TargetFrameworks entry) from the 10.0 line to a supported LTS line (see the replacement), for example net10.0.",
          targets: "declaration",
        },
        {
          id: "raise-sdk-pin",
          title: "Raise the SDK pin",
          instructions:
            "Update the sdk version in global.json to an SDK of the same supported line, or remove the pin if the repository does not need one.",
          targets: "all",
        },
        {
          id: "align-ci-and-images",
          title: "Align CI and container images",
          instructions:
            "Update setup-dotnet versions in CI and the mcr.microsoft.com/dotnet images in Dockerfiles to the new line.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "dotnet --list-sdks && dotnet --list-runtimes",
          purpose: "Confirm the SDK and runtime in use are the intended supported release.",
        },
        { command: "dotnet build && dotnet test", purpose: "Build and test every project on the new target." },
      ],
    },
  },
  {
    id: "dotnet.runtime.end-of-support-9.0",
    ecosystem: "dotnet",
    purl: "pkg:generic/dotnet",
    vers: "vers:semver/>=9.0.0|<9.1.0",
    event: "end-of-support",
    title: ".NET 9 is no longer supported",
    summary:
      ".NET 9 (Standard Term Support) reached the end of its support on 2026-11-10. Microsoft no longer ships security or quality fixes for it. The same line applies to the SDK that carries it, so a global.json pinning an SDK 9.0.x is reported too.",
    severity: "high",
    replacement: ".NET 10 (LTS), or the newest supported .NET release",
    replacements: [
      {
        purl: "pkg:generic/dotnet",
        name: ".NET 10 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=10.0.0|<11.0.0",
        note: "Use the latest .NET 10 servicing patch. Microsoft lists support through 2028-11-14.",
      },
    ],
    deadline: "2026-11-10",
    sources: [
      {
        title: ".NET and .NET Core official support policy",
        url: "https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261110000000/https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        archivedAt: "2026-11-10",
      },
      {
        title: ".NET releases index (channel, support phase, end-of-life date)",
        url: "https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261110000000/https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        archivedAt: "2026-11-10",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Move the project files, global.json, CI images, and container base images to the same release line; a mix hides the old runtime.",
        "Read the breaking-changes list of each release between the old and new line before raising the target.",
        "This line is still supported today; the rule is a warning ahead of the announced date, so plan the move before it.",
      ],
      steps: [
        {
          id: "raise-target-framework",
          title: "Raise the target framework",
          instructions:
            "Change the reported TargetFramework (or TargetFrameworks entry) from the 9.0 line to a line that will still be supported after 2026-11-10, for example net10.0.",
          targets: "declaration",
        },
        {
          id: "raise-sdk-pin",
          title: "Raise the SDK pin",
          instructions:
            "Update the sdk version in global.json to an SDK of the same supported line, or remove the pin if the repository does not need one.",
          targets: "all",
        },
        {
          id: "align-ci-and-images",
          title: "Align CI and container images",
          instructions:
            "Update setup-dotnet versions in CI and the mcr.microsoft.com/dotnet images in Dockerfiles to the new line.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "dotnet --list-sdks && dotnet --list-runtimes",
          purpose: "Confirm the SDK and runtime in use are the intended supported release.",
        },
        { command: "dotnet build && dotnet test", purpose: "Build and test every project on the new target." },
      ],
    },
  },
  {
    id: "dotnet.runtime.end-of-support-8.0",
    ecosystem: "dotnet",
    purl: "pkg:generic/dotnet",
    vers: "vers:semver/>=8.0.0|<8.1.0",
    event: "end-of-support",
    title: ".NET 8 is no longer supported",
    summary:
      ".NET 8 (Long Term Support) reached the end of its support on 2026-11-10. Microsoft no longer ships security or quality fixes for it. The same line applies to the SDK that carries it, so a global.json pinning an SDK 8.0.x is reported too.",
    severity: "high",
    replacement: ".NET 10 (LTS), or the newest supported .NET release",
    replacements: [
      {
        purl: "pkg:generic/dotnet",
        name: ".NET 10 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=10.0.0|<11.0.0",
        note: "Use the latest .NET 10 servicing patch. Microsoft lists support through 2028-11-14.",
      },
    ],
    deadline: "2026-11-10",
    sources: [
      {
        title: ".NET and .NET Core official support policy",
        url: "https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261110000000/https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        archivedAt: "2026-11-10",
      },
      {
        title: ".NET releases index (channel, support phase, end-of-life date)",
        url: "https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261110000000/https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        archivedAt: "2026-11-10",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Move the project files, global.json, CI images, and container base images to the same release line; a mix hides the old runtime.",
        "Read the breaking-changes list of each release between the old and new line before raising the target.",
        "This line is still supported today; the rule is a warning ahead of the announced date, so plan the move before it.",
      ],
      steps: [
        {
          id: "raise-target-framework",
          title: "Raise the target framework",
          instructions:
            "Change the reported TargetFramework (or TargetFrameworks entry) from the 8.0 line to a line that will still be supported after 2026-11-10, for example net10.0.",
          targets: "declaration",
        },
        {
          id: "raise-sdk-pin",
          title: "Raise the SDK pin",
          instructions:
            "Update the sdk version in global.json to an SDK of the same supported line, or remove the pin if the repository does not need one.",
          targets: "all",
        },
        {
          id: "align-ci-and-images",
          title: "Align CI and container images",
          instructions:
            "Update setup-dotnet versions in CI and the mcr.microsoft.com/dotnet images in Dockerfiles to the new line.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "dotnet --list-sdks && dotnet --list-runtimes",
          purpose: "Confirm the SDK and runtime in use are the intended supported release.",
        },
        { command: "dotnet build && dotnet test", purpose: "Build and test every project on the new target." },
      ],
    },
  },
  {
    id: "dotnet.runtime.end-of-support-7.0",
    ecosystem: "dotnet",
    purl: "pkg:generic/dotnet",
    vers: "vers:semver/>=7.0.0|<7.1.0",
    event: "end-of-support",
    title: ".NET 7 is no longer supported",
    summary:
      ".NET 7 (Standard Term Support) reached the end of its support on 2024-05-14. Microsoft no longer ships security or quality fixes for it. The same line applies to the SDK that carries it, so a global.json pinning an SDK 7.0.x is reported too.",
    severity: "high",
    replacement: ".NET 10 (LTS), or the newest supported .NET release",
    replacements: [
      {
        purl: "pkg:generic/dotnet",
        name: ".NET 10 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=10.0.0|<11.0.0",
        note: "Use the latest .NET 10 servicing patch. Microsoft lists support through 2028-11-14.",
      },
    ],
    deadline: "2024-05-14",
    sources: [
      {
        title: ".NET and .NET Core official support policy",
        url: "https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        archivedAt: "2026-10-17",
      },
      {
        title: ".NET releases index (channel, support phase, end-of-life date)",
        url: "https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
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
        "Move the project files, global.json, CI images, and container base images to the same release line; a mix hides the old runtime.",
        "Read the breaking-changes list of each release between the old and new line before raising the target.",
      ],
      steps: [
        {
          id: "raise-target-framework",
          title: "Raise the target framework",
          instructions:
            "Change the reported TargetFramework (or TargetFrameworks entry) from the 7.0 line to a supported one, for example net10.0.",
          targets: "declaration",
        },
        {
          id: "raise-sdk-pin",
          title: "Raise the SDK pin",
          instructions:
            "Update the sdk version in global.json to an SDK of the same supported line, or remove the pin if the repository does not need one.",
          targets: "all",
        },
        {
          id: "align-ci-and-images",
          title: "Align CI and container images",
          instructions:
            "Update setup-dotnet versions in CI and the mcr.microsoft.com/dotnet images in Dockerfiles to the new line.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "dotnet --list-sdks && dotnet --list-runtimes",
          purpose: "Confirm the SDK and runtime in use are the intended supported release.",
        },
        { command: "dotnet build && dotnet test", purpose: "Build and test every project on the new target." },
      ],
    },
  },
  {
    id: "dotnet.runtime.end-of-support-6.0",
    ecosystem: "dotnet",
    purl: "pkg:generic/dotnet",
    vers: "vers:semver/>=6.0.0|<6.1.0",
    event: "end-of-support",
    title: ".NET 6 is no longer supported",
    summary:
      ".NET 6 (Long Term Support) reached the end of its support on 2024-11-12. Microsoft no longer ships security or quality fixes for it. The same line applies to the SDK that carries it, so a global.json pinning an SDK 6.0.x is reported too.",
    severity: "high",
    replacement: ".NET 10 (LTS), or the newest supported .NET release",
    replacements: [
      {
        purl: "pkg:generic/dotnet",
        name: ".NET 10 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=10.0.0|<11.0.0",
        note: "Use the latest .NET 10 servicing patch. Microsoft lists support through 2028-11-14.",
      },
    ],
    deadline: "2024-11-12",
    sources: [
      {
        title: ".NET and .NET Core official support policy",
        url: "https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        archivedAt: "2026-10-17",
      },
      {
        title: ".NET releases index (channel, support phase, end-of-life date)",
        url: "https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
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
        "Move the project files, global.json, CI images, and container base images to the same release line; a mix hides the old runtime.",
        "Read the breaking-changes list of each release between the old and new line before raising the target.",
      ],
      steps: [
        {
          id: "raise-target-framework",
          title: "Raise the target framework",
          instructions:
            "Change the reported TargetFramework (or TargetFrameworks entry) from the 6.0 line to a supported one, for example net10.0.",
          targets: "declaration",
        },
        {
          id: "raise-sdk-pin",
          title: "Raise the SDK pin",
          instructions:
            "Update the sdk version in global.json to an SDK of the same supported line, or remove the pin if the repository does not need one.",
          targets: "all",
        },
        {
          id: "align-ci-and-images",
          title: "Align CI and container images",
          instructions:
            "Update setup-dotnet versions in CI and the mcr.microsoft.com/dotnet images in Dockerfiles to the new line.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "dotnet --list-sdks && dotnet --list-runtimes",
          purpose: "Confirm the SDK and runtime in use are the intended supported release.",
        },
        { command: "dotnet build && dotnet test", purpose: "Build and test every project on the new target." },
      ],
    },
  },
  {
    id: "dotnet.runtime.end-of-support-5.0",
    ecosystem: "dotnet",
    purl: "pkg:generic/dotnet",
    vers: "vers:semver/>=5.0.0|<5.1.0",
    event: "end-of-support",
    title: ".NET 5 is no longer supported",
    summary:
      ".NET 5 (Standard Term Support) reached the end of its support on 2022-05-10. Microsoft no longer ships security or quality fixes for it. The same line applies to the SDK that carries it, so a global.json pinning an SDK 5.0.x is reported too.",
    severity: "high",
    replacement: ".NET 10 (LTS), or the newest supported .NET release",
    replacements: [
      {
        purl: "pkg:generic/dotnet",
        name: ".NET 10 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=10.0.0|<11.0.0",
        note: "Use the latest .NET 10 servicing patch. Microsoft lists support through 2028-11-14.",
      },
    ],
    deadline: "2022-05-10",
    sources: [
      {
        title: ".NET and .NET Core official support policy",
        url: "https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        archivedAt: "2026-10-17",
      },
      {
        title: ".NET releases index (channel, support phase, end-of-life date)",
        url: "https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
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
        "Move the project files, global.json, CI images, and container base images to the same release line; a mix hides the old runtime.",
        "Read the breaking-changes list of each release between the old and new line before raising the target.",
      ],
      steps: [
        {
          id: "raise-target-framework",
          title: "Raise the target framework",
          instructions:
            "Change the reported TargetFramework (or TargetFrameworks entry) from the 5.0 line to a supported one, for example net10.0.",
          targets: "declaration",
        },
        {
          id: "raise-sdk-pin",
          title: "Raise the SDK pin",
          instructions:
            "Update the sdk version in global.json to an SDK of the same supported line, or remove the pin if the repository does not need one.",
          targets: "all",
        },
        {
          id: "align-ci-and-images",
          title: "Align CI and container images",
          instructions:
            "Update setup-dotnet versions in CI and the mcr.microsoft.com/dotnet images in Dockerfiles to the new line.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "dotnet --list-sdks && dotnet --list-runtimes",
          purpose: "Confirm the SDK and runtime in use are the intended supported release.",
        },
        { command: "dotnet build && dotnet test", purpose: "Build and test every project on the new target." },
      ],
    },
  },
  {
    id: "dotnet.runtime.end-of-support-3.1",
    ecosystem: "dotnet",
    purl: "pkg:generic/dotnet",
    vers: "vers:semver/>=3.1.0|<3.2.0",
    event: "end-of-support",
    title: ".NET Core 3.1 is no longer supported",
    summary:
      ".NET Core 3.1 (Long Term Support) reached the end of its support on 2022-12-13. Microsoft no longer ships security or quality fixes for it. The same line applies to the SDK that carries it, so a global.json pinning an SDK 3.1.x is reported too.",
    severity: "high",
    replacement: ".NET 10 (LTS), or the newest supported .NET release",
    replacements: [
      {
        purl: "pkg:generic/dotnet",
        name: ".NET 10 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=10.0.0|<11.0.0",
        note: "Use the latest .NET 10 servicing patch. Microsoft lists support through 2028-11-14.",
      },
    ],
    deadline: "2022-12-13",
    sources: [
      {
        title: ".NET and .NET Core official support policy",
        url: "https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        archivedAt: "2026-10-17",
      },
      {
        title: ".NET releases index (channel, support phase, end-of-life date)",
        url: "https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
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
        "Move the project files, global.json, CI images, and container base images to the same release line; a mix hides the old runtime.",
        "Read the breaking-changes list of each release between the old and new line before raising the target.",
      ],
      steps: [
        {
          id: "raise-target-framework",
          title: "Raise the target framework",
          instructions:
            "Change the reported TargetFramework (or TargetFrameworks entry) from the 3.1 line to a supported one, for example net10.0.",
          targets: "declaration",
        },
        {
          id: "raise-sdk-pin",
          title: "Raise the SDK pin",
          instructions:
            "Update the sdk version in global.json to an SDK of the same supported line, or remove the pin if the repository does not need one.",
          targets: "all",
        },
        {
          id: "align-ci-and-images",
          title: "Align CI and container images",
          instructions:
            "Update setup-dotnet versions in CI and the mcr.microsoft.com/dotnet images in Dockerfiles to the new line.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "dotnet --list-sdks && dotnet --list-runtimes",
          purpose: "Confirm the SDK and runtime in use are the intended supported release.",
        },
        { command: "dotnet build && dotnet test", purpose: "Build and test every project on the new target." },
      ],
    },
  },
  {
    id: "dotnet.runtime.end-of-support-3.0",
    ecosystem: "dotnet",
    purl: "pkg:generic/dotnet",
    vers: "vers:semver/>=3.0.0|<3.1.0",
    event: "end-of-support",
    title: ".NET Core 3.0 is no longer supported",
    summary:
      ".NET Core 3.0 (Standard Term Support) reached the end of its support on 2020-03-03. Microsoft no longer ships security or quality fixes for it. The same line applies to the SDK that carries it, so a global.json pinning an SDK 3.0.x is reported too.",
    severity: "high",
    replacement: ".NET 10 (LTS), or the newest supported .NET release",
    replacements: [
      {
        purl: "pkg:generic/dotnet",
        name: ".NET 10 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=10.0.0|<11.0.0",
        note: "Use the latest .NET 10 servicing patch. Microsoft lists support through 2028-11-14.",
      },
    ],
    deadline: "2020-03-03",
    sources: [
      {
        title: ".NET and .NET Core official support policy",
        url: "https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        archivedAt: "2026-10-19",
      },
      {
        title: ".NET releases index (channel, support phase, end-of-life date)",
        url: "https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        archivedAt: "2026-10-19",
      },
    ],
    provenance: {
      observedAt: "2026-10-19",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "dotnet-1",
    },
    migration: {
      constraints: [
        "Move the project files, global.json, CI images, and container base images to the same release line; a mix hides the old runtime.",
        "Read the breaking-changes list of each release between the old and new line before raising the target.",
      ],
      steps: [
        {
          id: "raise-target-framework",
          title: "Raise the target framework",
          instructions:
            "Change the reported TargetFramework (or TargetFrameworks entry) from the 3.0 line to a supported one, for example net10.0.",
          targets: "declaration",
        },
        {
          id: "raise-sdk-pin",
          title: "Raise the SDK pin",
          instructions:
            "Update the sdk version in global.json to an SDK of the same supported line, or remove the pin if the repository does not need one.",
          targets: "all",
        },
        {
          id: "align-ci-and-images",
          title: "Align CI and container images",
          instructions:
            "Update setup-dotnet versions in CI and the mcr.microsoft.com/dotnet images in Dockerfiles to the new line.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "dotnet --list-sdks && dotnet --list-runtimes",
          purpose: "Confirm the SDK and runtime in use are the intended supported release.",
        },
        { command: "dotnet build && dotnet test", purpose: "Build and test every project on the new target." },
      ],
    },
  },
  {
    id: "dotnet.runtime.end-of-support-2.2",
    ecosystem: "dotnet",
    purl: "pkg:generic/dotnet",
    vers: "vers:semver/>=2.2.0|<2.3.0",
    event: "end-of-support",
    title: ".NET Core 2.2 is no longer supported",
    summary:
      ".NET Core 2.2 (Standard Term Support) reached the end of its support on 2019-12-23. Microsoft no longer ships security or quality fixes for it. The same line applies to the SDK that carries it, so a global.json pinning an SDK 2.2.x is reported too.",
    severity: "high",
    replacement: ".NET 10 (LTS), or the newest supported .NET release",
    replacements: [
      {
        purl: "pkg:generic/dotnet",
        name: ".NET 10 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=10.0.0|<11.0.0",
        note: "Use the latest .NET 10 servicing patch. Microsoft lists support through 2028-11-14.",
      },
    ],
    deadline: "2019-12-23",
    sources: [
      {
        title: ".NET and .NET Core official support policy",
        url: "https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        archivedAt: "2026-10-19",
      },
      {
        title: ".NET releases index (channel, support phase, end-of-life date)",
        url: "https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        archivedAt: "2026-10-19",
      },
    ],
    provenance: {
      observedAt: "2026-10-19",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "dotnet-1",
    },
    migration: {
      constraints: [
        "Move the project files, global.json, CI images, and container base images to the same release line; a mix hides the old runtime.",
        "Read the breaking-changes list of each release between the old and new line before raising the target.",
      ],
      steps: [
        {
          id: "raise-target-framework",
          title: "Raise the target framework",
          instructions:
            "Change the reported TargetFramework (or TargetFrameworks entry) from the 2.2 line to a supported one, for example net10.0.",
          targets: "declaration",
        },
        {
          id: "raise-sdk-pin",
          title: "Raise the SDK pin",
          instructions:
            "Update the sdk version in global.json to an SDK of the same supported line, or remove the pin if the repository does not need one.",
          targets: "all",
        },
        {
          id: "align-ci-and-images",
          title: "Align CI and container images",
          instructions:
            "Update setup-dotnet versions in CI and the mcr.microsoft.com/dotnet images in Dockerfiles to the new line.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "dotnet --list-sdks && dotnet --list-runtimes",
          purpose: "Confirm the SDK and runtime in use are the intended supported release.",
        },
        { command: "dotnet build && dotnet test", purpose: "Build and test every project on the new target." },
      ],
    },
  },
  {
    id: "dotnet.runtime.end-of-support-2.1",
    ecosystem: "dotnet",
    purl: "pkg:generic/dotnet",
    vers: "vers:semver/>=2.1.0|<2.2.0",
    event: "end-of-support",
    title: ".NET Core 2.1 is no longer supported",
    summary:
      ".NET Core 2.1 (Long Term Support) reached the end of its support on 2021-08-21. Microsoft no longer ships security or quality fixes for it. The same line applies to the SDK that carries it, so a global.json pinning an SDK 2.1.x is reported too.",
    severity: "high",
    replacement: ".NET 10 (LTS), or the newest supported .NET release",
    replacements: [
      {
        purl: "pkg:generic/dotnet",
        name: ".NET 10 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=10.0.0|<11.0.0",
        note: "Use the latest .NET 10 servicing patch. Microsoft lists support through 2028-11-14.",
      },
    ],
    deadline: "2021-08-21",
    sources: [
      {
        title: ".NET and .NET Core official support policy",
        url: "https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        archivedAt: "2026-10-19",
      },
      {
        title: ".NET releases index (channel, support phase, end-of-life date)",
        url: "https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        archivedAt: "2026-10-19",
      },
    ],
    provenance: {
      observedAt: "2026-10-19",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "dotnet-1",
    },
    migration: {
      constraints: [
        "Move the project files, global.json, CI images, and container base images to the same release line; a mix hides the old runtime.",
        "Read the breaking-changes list of each release between the old and new line before raising the target.",
      ],
      steps: [
        {
          id: "raise-target-framework",
          title: "Raise the target framework",
          instructions:
            "Change the reported TargetFramework (or TargetFrameworks entry) from the 2.1 line to a supported one, for example net10.0.",
          targets: "declaration",
        },
        {
          id: "raise-sdk-pin",
          title: "Raise the SDK pin",
          instructions:
            "Update the sdk version in global.json to an SDK of the same supported line, or remove the pin if the repository does not need one.",
          targets: "all",
        },
        {
          id: "align-ci-and-images",
          title: "Align CI and container images",
          instructions:
            "Update setup-dotnet versions in CI and the mcr.microsoft.com/dotnet images in Dockerfiles to the new line.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "dotnet --list-sdks && dotnet --list-runtimes",
          purpose: "Confirm the SDK and runtime in use are the intended supported release.",
        },
        { command: "dotnet build && dotnet test", purpose: "Build and test every project on the new target." },
      ],
    },
  },
  {
    id: "dotnet.runtime.end-of-support-2.0",
    ecosystem: "dotnet",
    purl: "pkg:generic/dotnet",
    vers: "vers:semver/>=2.0.0|<2.1.0",
    event: "end-of-support",
    title: ".NET Core 2.0 is no longer supported",
    summary:
      ".NET Core 2.0 (Standard Term Support) reached the end of its support on 2018-10-01. Microsoft no longer ships security or quality fixes for it. The same line applies to the SDK that carries it, so a global.json pinning an SDK 2.0.x is reported too.",
    severity: "high",
    replacement: ".NET 10 (LTS), or the newest supported .NET release",
    replacements: [
      {
        purl: "pkg:generic/dotnet",
        name: ".NET 10 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=10.0.0|<11.0.0",
        note: "Use the latest .NET 10 servicing patch. Microsoft lists support through 2028-11-14.",
      },
    ],
    deadline: "2018-10-01",
    sources: [
      {
        title: ".NET and .NET Core official support policy",
        url: "https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        archivedAt: "2026-10-19",
      },
      {
        title: ".NET releases index (channel, support phase, end-of-life date)",
        url: "https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        archivedAt: "2026-10-19",
      },
    ],
    provenance: {
      observedAt: "2026-10-19",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "dotnet-1",
    },
    migration: {
      constraints: [
        "Move the project files, global.json, CI images, and container base images to the same release line; a mix hides the old runtime.",
        "Read the breaking-changes list of each release between the old and new line before raising the target.",
      ],
      steps: [
        {
          id: "raise-target-framework",
          title: "Raise the target framework",
          instructions:
            "Change the reported TargetFramework (or TargetFrameworks entry) from the 2.0 line to a supported one, for example net10.0.",
          targets: "declaration",
        },
        {
          id: "raise-sdk-pin",
          title: "Raise the SDK pin",
          instructions:
            "Update the sdk version in global.json to an SDK of the same supported line, or remove the pin if the repository does not need one.",
          targets: "all",
        },
        {
          id: "align-ci-and-images",
          title: "Align CI and container images",
          instructions:
            "Update setup-dotnet versions in CI and the mcr.microsoft.com/dotnet images in Dockerfiles to the new line.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "dotnet --list-sdks && dotnet --list-runtimes",
          purpose: "Confirm the SDK and runtime in use are the intended supported release.",
        },
        { command: "dotnet build && dotnet test", purpose: "Build and test every project on the new target." },
      ],
    },
  },
  {
    id: "dotnet.runtime.end-of-support-1.1",
    ecosystem: "dotnet",
    purl: "pkg:generic/dotnet",
    vers: "vers:semver/>=1.1.0|<1.2.0",
    event: "end-of-support",
    title: ".NET Core 1.1 is no longer supported",
    summary:
      ".NET Core 1.1 (Long Term Support) reached the end of its support on 2019-06-27. Microsoft no longer ships security or quality fixes for it. The same line applies to the SDK that carries it, so a global.json pinning an SDK 1.1.x is reported too.",
    severity: "high",
    replacement: ".NET 10 (LTS), or the newest supported .NET release",
    replacements: [
      {
        purl: "pkg:generic/dotnet",
        name: ".NET 10 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=10.0.0|<11.0.0",
        note: "Use the latest .NET 10 servicing patch. Microsoft lists support through 2028-11-14.",
      },
    ],
    deadline: "2019-06-27",
    sources: [
      {
        title: ".NET and .NET Core official support policy",
        url: "https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        archivedAt: "2026-10-19",
      },
      {
        title: ".NET releases index (channel, support phase, end-of-life date)",
        url: "https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        archivedAt: "2026-10-19",
      },
    ],
    provenance: {
      observedAt: "2026-10-19",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "dotnet-1",
    },
    migration: {
      constraints: [
        "Move the project files, global.json, CI images, and container base images to the same release line; a mix hides the old runtime.",
        "Read the breaking-changes list of each release between the old and new line before raising the target.",
      ],
      steps: [
        {
          id: "raise-target-framework",
          title: "Raise the target framework",
          instructions:
            "Change the reported TargetFramework (or TargetFrameworks entry) from the 1.1 line to a supported one, for example net10.0.",
          targets: "declaration",
        },
        {
          id: "raise-sdk-pin",
          title: "Raise the SDK pin",
          instructions:
            "Update the sdk version in global.json to an SDK of the same supported line, or remove the pin if the repository does not need one.",
          targets: "all",
        },
        {
          id: "align-ci-and-images",
          title: "Align CI and container images",
          instructions:
            "Update setup-dotnet versions in CI and the mcr.microsoft.com/dotnet images in Dockerfiles to the new line.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "dotnet --list-sdks && dotnet --list-runtimes",
          purpose: "Confirm the SDK and runtime in use are the intended supported release.",
        },
        { command: "dotnet build && dotnet test", purpose: "Build and test every project on the new target." },
      ],
    },
  },
  {
    id: "dotnet.runtime.end-of-support-1.0",
    ecosystem: "dotnet",
    purl: "pkg:generic/dotnet",
    vers: "vers:semver/>=1.0.0|<1.1.0",
    event: "end-of-support",
    title: ".NET Core 1.0 is no longer supported",
    summary:
      ".NET Core 1.0 (Long Term Support) reached the end of its support on 2019-06-27. Microsoft no longer ships security or quality fixes for it. The same line applies to the SDK that carries it, so a global.json pinning an SDK 1.0.x is reported too.",
    severity: "high",
    replacement: ".NET 10 (LTS), or the newest supported .NET release",
    replacements: [
      {
        purl: "pkg:generic/dotnet",
        name: ".NET 10 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=10.0.0|<11.0.0",
        note: "Use the latest .NET 10 servicing patch. Microsoft lists support through 2028-11-14.",
      },
    ],
    deadline: "2019-06-27",
    sources: [
      {
        title: ".NET and .NET Core official support policy",
        url: "https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://dotnet.microsoft.com/platform/support/policy/dotnet-core",
        archivedAt: "2026-10-19",
      },
      {
        title: ".NET releases index (channel, support phase, end-of-life date)",
        url: "https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/releases-index.json",
        archivedAt: "2026-10-19",
      },
    ],
    provenance: {
      observedAt: "2026-10-19",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "dotnet-1",
    },
    migration: {
      constraints: [
        "Move the project files, global.json, CI images, and container base images to the same release line; a mix hides the old runtime.",
        "Read the breaking-changes list of each release between the old and new line before raising the target.",
      ],
      steps: [
        {
          id: "raise-target-framework",
          title: "Raise the target framework",
          instructions:
            "Change the reported TargetFramework (or TargetFrameworks entry) from the 1.0 line to a supported one, for example net10.0.",
          targets: "declaration",
        },
        {
          id: "raise-sdk-pin",
          title: "Raise the SDK pin",
          instructions:
            "Update the sdk version in global.json to an SDK of the same supported line, or remove the pin if the repository does not need one.",
          targets: "all",
        },
        {
          id: "align-ci-and-images",
          title: "Align CI and container images",
          instructions:
            "Update setup-dotnet versions in CI and the mcr.microsoft.com/dotnet images in Dockerfiles to the new line.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "dotnet --list-sdks && dotnet --list-runtimes",
          purpose: "Confirm the SDK and runtime in use are the intended supported release.",
        },
        { command: "dotnet build && dotnet test", purpose: "Build and test every project on the new target." },
      ],
    },
  },
  {
    id: "dotnet.package.windowsazure-storage.deprecated",
    ecosystem: "dotnet",
    purl: "pkg:nuget/WindowsAzure.Storage",
    vers: "vers:nuget/*",
    event: "deprecated",
    title: "WindowsAzure.Storage is deprecated on NuGet",
    summary:
      "Microsoft marked every version of WindowsAzure.Storage as deprecated (reason: Legacy) because the package has been obsolete since 2023-03-31 and is no longer maintained or monitored. The deprecation names Azure.Storage.Common as the replacement.",
    severity: "medium",
    replacement:
      "Azure.Storage.Blobs, Azure.Storage.Queues, Azure.Storage.Files.Shares, or Azure.Data.Tables, with Azure.Storage.Common",
    deadline: "2023-03-31",
    sources: [
      {
        title: "WindowsAzure.Storage on NuGet (deprecation metadata)",
        url: "https://www.nuget.org/packages/WindowsAzure.Storage",
        accessedAt: "2026-10-17",
        archiveUrl: "https://web.archive.org/web/20261017000000/https://www.nuget.org/packages/WindowsAzure.Storage",
        archivedAt: "2026-10-17",
      },
      {
        title: "NuGet package deprecation",
        url: "https://learn.microsoft.com/nuget/nuget-org/deprecate-packages",
        accessedAt: "2026-10-17",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://learn.microsoft.com/nuget/nuget-org/deprecate-packages",
        archivedAt: "2026-10-17",
      },
      {
        title: "Azure SDK support policies",
        url: "https://azure.github.io/azure-sdk/policies_support.html",
        accessedAt: "2026-10-17",
        archiveUrl:
          "https://web.archive.org/web/20261017000000/https://azure.github.io/azure-sdk/policies_support.html",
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
        "Keep the data format and the blob, queue, and table names the same; only the client library changes.",
      ],
      steps: [
        {
          id: "replace-windowsazure-storage",
          title: "Move to the Azure.Storage.* packages",
          instructions:
            "Replace WindowsAzure.Storage with the package for each service in use (Azure.Storage.Blobs, Azure.Storage.Queues, Azure.Storage.Files.Shares, or Azure.Data.Tables) and update CloudStorageAccount and CloudBlobClient code to the new client types.",
          targets: "all",
        },
      ],
      verification: [
        { command: "dotnet build && dotnet test", purpose: "Build and test after the client library change." },
      ],
    },
    usage: [
      { kind: "import", language: "csharp", module: "Microsoft.WindowsAzure.Storage" },
      {
        kind: "call",
        language: "csharp",
        module: "Microsoft.WindowsAzure.Storage",
        targets: ["CloudStorageAccount.Parse", "CloudStorageAccount.TryParse", "CloudStorageAccount"],
      },
      {
        kind: "call",
        language: "csharp",
        module: "Microsoft.WindowsAzure.Storage.Blob",
        targets: ["CloudBlobClient", "CloudBlobContainer", "CloudBlockBlob"],
      },
      {
        kind: "call",
        language: "csharp",
        module: "Microsoft.WindowsAzure.Storage.Queue",
        targets: ["CloudQueueClient", "CloudQueue"],
      },
      {
        kind: "call",
        language: "csharp",
        module: "Microsoft.WindowsAzure.Storage.Table",
        targets: ["CloudTableClient", "CloudTable"],
      },
    ],
  },
  {
    id: "dotnet.package.microsoft-azure-documentdb.deprecated",
    ecosystem: "dotnet",
    purl: "pkg:nuget/Microsoft.Azure.DocumentDB",
    vers: "vers:nuget/*",
    event: "deprecated",
    title: "Microsoft.Azure.DocumentDB is deprecated on NuGet",
    summary:
      'NuGet marks all 36 listed versions of Microsoft.Azure.DocumentDB as deprecated (reason: Legacy). The publisher\'s message: "Please note, this package is obsolete as of 3/31/2023 and is no longer maintained or monitored. Microsoft encourages you to upgrade to the replacement package, Microsoft.Azure.Cosmos, to continue receiving updates. Refer to our deprecation policy (https://aka.ms/azsdk/support-policies) for more details."',
    severity: "medium",
    replacement: "Microsoft.Azure.Cosmos",
    deadline: "2023-03-31",
    sources: [
      {
        title: "Microsoft.Azure.DocumentDB on NuGet (deprecation metadata)",
        url: "https://www.nuget.org/packages/Microsoft.Azure.DocumentDB",
        accessedAt: "2026-10-19",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://www.nuget.org/packages/Microsoft.Azure.DocumentDB",
        archivedAt: "2026-10-19",
      },
      {
        title: "NuGet package deprecation",
        url: "https://learn.microsoft.com/nuget/nuget-org/deprecate-packages",
        accessedAt: "2026-10-19",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://learn.microsoft.com/nuget/nuget-org/deprecate-packages",
        archivedAt: "2026-10-19",
      },
    ],
    provenance: {
      observedAt: "2026-10-19",
      reviewedAt: "2026-10-19",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "dotnet-2",
    },
    migration: {
      constraints: [
        "Keep the account, database, and container names and the stored documents the same; only the client library changes.",
        'The Cosmos DB v3 SDK names collections "containers" and replaces DocumentClient with CosmosClient; check queries and partition key handling after the move.',
      ],
      steps: [
        {
          id: "replace-documentdb",
          title: "Move to Microsoft.Azure.Cosmos",
          instructions:
            "Replace Microsoft.Azure.DocumentDB with Microsoft.Azure.Cosmos and update DocumentClient code to CosmosClient, Database, and Container.",
          targets: "all",
        },
      ],
      verification: [
        { command: "dotnet build && dotnet test", purpose: "Build and test after the client library change." },
      ],
    },
    usage: [
      { kind: "import", language: "csharp", module: "Microsoft.Azure.Documents.Client" },
      { kind: "import", language: "csharp", module: "Microsoft.Azure.Documents" },
      { kind: "call", language: "csharp", module: "Microsoft.Azure.Documents.Client", targets: ["DocumentClient"] },
    ],
  },
  {
    id: "dotnet.package.microsoft-azure-servicebus.deprecated",
    ecosystem: "dotnet",
    purl: "pkg:nuget/Microsoft.Azure.ServiceBus",
    vers: "vers:nuget/*",
    event: "deprecated",
    title: "Microsoft.Azure.ServiceBus is deprecated on NuGet",
    summary:
      'NuGet marks all 33 listed versions of Microsoft.Azure.ServiceBus as deprecated (reason: Legacy). The publisher\'s message: "Please note, this package is obsolete as of 9/30/2026 and is no longer maintained or monitored. Microsoft encourages you to upgrade to the replacement package, Azure.Messaging.ServiceBus, to continue receiving updates. Refer to the migration guide (https://aka.ms/azsdk/net/migrate/sb) for guidance on upgrading. Refer to our deprecation policy (https://aka.ms/azsdk/support-policies) for more details."',
    severity: "medium",
    replacement: "Azure.Messaging.ServiceBus",
    deadline: "2026-09-30",
    sources: [
      {
        title: "Microsoft.Azure.ServiceBus on NuGet (deprecation metadata)",
        url: "https://www.nuget.org/packages/Microsoft.Azure.ServiceBus",
        accessedAt: "2026-10-19",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://www.nuget.org/packages/Microsoft.Azure.ServiceBus",
        archivedAt: "2026-10-19",
      },
      {
        title: "NuGet package deprecation",
        url: "https://learn.microsoft.com/nuget/nuget-org/deprecate-packages",
        accessedAt: "2026-10-19",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://learn.microsoft.com/nuget/nuget-org/deprecate-packages",
        archivedAt: "2026-10-19",
      },
    ],
    provenance: {
      observedAt: "2026-10-19",
      reviewedAt: "2026-10-19",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "dotnet-2",
    },
    migration: {
      constraints: [
        "Keep the namespace, queue, topic, and subscription names the same; only the client library changes.",
        "Read the migration guide first: message settlement, sessions, and retry options moved to ServiceBusClient, ServiceBusSender, ServiceBusReceiver, and ServiceBusProcessor.",
      ],
      steps: [
        {
          id: "replace-servicebus",
          title: "Move to Azure.Messaging.ServiceBus",
          instructions:
            "Replace Microsoft.Azure.ServiceBus with Azure.Messaging.ServiceBus and update QueueClient, TopicClient, and SubscriptionClient code to ServiceBusClient with senders, receivers, or processors.",
          targets: "all",
        },
      ],
      verification: [
        { command: "dotnet build && dotnet test", purpose: "Build and test after the client library change." },
      ],
    },
    usage: [
      { kind: "import", language: "csharp", module: "Microsoft.Azure.ServiceBus" },
      {
        kind: "call",
        language: "csharp",
        module: "Microsoft.Azure.ServiceBus",
        targets: ["QueueClient", "TopicClient", "SubscriptionClient"],
      },
      {
        kind: "call",
        language: "csharp",
        module: "Microsoft.Azure.ServiceBus.Core",
        targets: ["MessageSender", "MessageReceiver"],
      },
    ],
  },
  {
    id: "dotnet.package.microsoft-azure-storage-blob.deprecated",
    ecosystem: "dotnet",
    purl: "pkg:nuget/Microsoft.Azure.Storage.Blob",
    vers: "vers:nuget/*",
    event: "deprecated",
    title: "Microsoft.Azure.Storage.Blob is deprecated on NuGet",
    summary:
      'NuGet marks all 24 listed versions of Microsoft.Azure.Storage.Blob as deprecated (reason: Legacy). The publisher\'s message: "Please note, this package is obsolete as of 3/31/2023 and is no longer maintained or monitored. Microsoft encourages you to upgrade to the replacement package, Azure.Storage.Blobs, to continue receiving updates. Refer to the migration guide (https://github.com/Azure/azure-sdk-for-net/blob/master/sdk/storage/Azure.Storage.Blobs/AzureStorageNetMigrationV12.md) for guidance on upgrading. Refer to our deprecation policy (https://aka.ms/azsdk/support-policies) for more details."',
    severity: "medium",
    replacement: "Azure.Storage.Blobs",
    deadline: "2023-03-31",
    sources: [
      {
        title: "Microsoft.Azure.Storage.Blob on NuGet (deprecation metadata)",
        url: "https://www.nuget.org/packages/Microsoft.Azure.Storage.Blob",
        accessedAt: "2026-10-19",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://www.nuget.org/packages/Microsoft.Azure.Storage.Blob",
        archivedAt: "2026-10-19",
      },
      {
        title: "NuGet package deprecation",
        url: "https://learn.microsoft.com/nuget/nuget-org/deprecate-packages",
        accessedAt: "2026-10-19",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://learn.microsoft.com/nuget/nuget-org/deprecate-packages",
        archivedAt: "2026-10-19",
      },
    ],
    provenance: {
      observedAt: "2026-10-19",
      reviewedAt: "2026-10-19",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "dotnet-2",
    },
    migration: {
      constraints: [
        "Keep the container and blob names and the stored data the same; only the client library changes.",
        "Read the v12 migration guide: CloudStorageAccount and CloudBlobClient become BlobServiceClient, and blob handles become BlobClient types.",
      ],
      steps: [
        {
          id: "replace-azure-storage-blob",
          title: "Move to Azure.Storage.Blobs",
          instructions:
            "Replace Microsoft.Azure.Storage.Blob with Azure.Storage.Blobs and update CloudStorageAccount, CloudBlobClient, CloudBlobContainer, and CloudBlockBlob code to BlobServiceClient, BlobContainerClient, and BlobClient.",
          targets: "all",
        },
      ],
      verification: [
        { command: "dotnet build && dotnet test", purpose: "Build and test after the client library change." },
      ],
    },
    usage: [
      { kind: "import", language: "csharp", module: "Microsoft.Azure.Storage.Blob" },
      {
        kind: "call",
        language: "csharp",
        module: "Microsoft.Azure.Storage",
        targets: ["CloudStorageAccount.Parse", "CloudStorageAccount.TryParse", "CloudStorageAccount"],
      },
      {
        kind: "call",
        language: "csharp",
        module: "Microsoft.Azure.Storage.Blob",
        targets: ["CloudBlobClient", "CloudBlobContainer", "CloudBlockBlob"],
      },
    ],
  },
  {
    id: "dotnet.package.microsoft-aspnet-mvc.end-of-support-4",
    ecosystem: "dotnet",
    purl: "pkg:nuget/Microsoft.AspNet.Mvc",
    vers: "vers:nuget/>=4.0.0|<5.0.0-0",
    event: "end-of-support",
    title: "Microsoft ASP.NET MVC 4 reached end of support",
    summary:
      "The official ASP.NET support policy lists 2019-07-01 as the end of support for ASP.NET MVC 4. The NuGet Gallery publishes the MVC 4 runtime assemblies under Microsoft.AspNet.Mvc.",
    severity: "high",
    deadline: "2019-07-01",
    sources: [
      {
        title: "ASP.NET official support policy",
        url: "https://dotnet.microsoft.com/en-us/platform/support/policy/aspnet",
        accessedAt: "2026-12-02",
      },
      {
        title: "Microsoft.AspNet.Mvc 4.0.20710 on the NuGet Gallery",
        url: "https://www.nuget.org/packages/Microsoft.AspNet.Mvc/4.0.20710",
        accessedAt: "2026-12-02",
      },
    ],
    provenance: { observedAt: "2026-12-02", reviewedAt: "2026-12-02", reviewer: "codex-agent", method: "manual" },
  },
  {
    id: "dotnet.package.microsoft-entityframeworkcore.end-of-support-8.0",
    ecosystem: "dotnet",
    purl: "pkg:nuget/Microsoft.EntityFrameworkCore",
    vers: "vers:nuget/>=8.0.0|<8.1.0-0",
    event: "end-of-support",
    title: "EF Core 8.0 reached end of support",
    summary: "Microsoft lists 2026-11-10 as the last supported day for the stable EF Core 8.0 release line.",
    severity: "high",
    deadline: "2026-11-10",
    sources: [
      {
        title: "EF Core releases and planning",
        url: "https://learn.microsoft.com/en-us/ef/core/what-is-new/",
        accessedAt: "2026-12-02",
      },
      {
        title: "Microsoft.EntityFrameworkCore 8.0.23 on the NuGet Gallery",
        url: "https://www.nuget.org/packages/Microsoft.EntityFrameworkCore/8.0.23",
        accessedAt: "2026-12-02",
      },
    ],
    provenance: { observedAt: "2026-12-02", reviewedAt: "2026-12-02", reviewer: "codex-agent", method: "manual" },
  },
  {
    id: "dotnet.package.microsoft-entityframeworkcore.end-of-support-9.0",
    ecosystem: "dotnet",
    purl: "pkg:nuget/Microsoft.EntityFrameworkCore",
    vers: "vers:nuget/>=9.0.0|<9.1.0-0",
    event: "end-of-support",
    title: "EF Core 9.0 reached end of support",
    summary: "Microsoft lists 2026-11-10 as the last supported day for the stable EF Core 9.0 release line.",
    severity: "high",
    deadline: "2026-11-10",
    sources: [
      {
        title: "EF Core releases and planning",
        url: "https://learn.microsoft.com/en-us/ef/core/what-is-new/",
        accessedAt: "2026-12-02",
      },
      {
        title: "Microsoft.EntityFrameworkCore 9.0.12 on the NuGet Gallery",
        url: "https://www.nuget.org/packages/Microsoft.EntityFrameworkCore/9.0.12",
        accessedAt: "2026-12-02",
      },
    ],
    provenance: { observedAt: "2026-12-02", reviewedAt: "2026-12-02", reviewer: "codex-agent", method: "manual" },
  },
  {
    id: "dotnet.api.binaryformatter.deprecated",
    ecosystem: "dotnet",
    purl: "pkg:generic/dotnet",
    vers: "vers:semver/>=5.0.0|<9.0.0",
    event: "deprecated",
    title: "BinaryFormatter serialization methods are obsolete",
    summary:
      ".NET 5 marked BinaryFormatter.Serialize and BinaryFormatter.Deserialize obsolete under SYSLIB0011. Later releases tightened enforcement before .NET 9 removed the implementation.",
    severity: "medium",
    replacement: "Migrate to an appropriate serializer, such as System.Text.Json.",
    sources: [
      {
        title: "BinaryFormatter serialization methods are obsolete and prohibited in ASP.NET apps",
        url: "https://learn.microsoft.com/en-us/dotnet/core/compatibility/core-libraries/5.0/binaryformatter-serialization-obsolete",
        accessedAt: "2026-12-02",
      },
    ],
    provenance: { observedAt: "2026-12-02", reviewedAt: "2026-12-02", reviewer: "codex-agent", method: "manual" },
    usage: [
      {
        kind: "call",
        language: "csharp",
        module: "System.Runtime.Serialization.Formatters.Binary",
        targets: ["BinaryFormatter.Serialize", "BinaryFormatter.Deserialize"],
      },
    ],
    "x-usage": { scope: "source" },
  },
  {
    id: "dotnet.api.binaryformatter.removed",
    ecosystem: "dotnet",
    purl: "pkg:generic/dotnet",
    vers: "vers:semver/>=9.0.0",
    event: "removed",
    title: "The in-box BinaryFormatter implementation is removed",
    summary:
      "Starting in .NET 9, the in-box BinaryFormatter implementation always throws PlatformNotSupportedException on use. The API remains callable but the implementation was removed.",
    severity: "high",
    replacement: "Migrate to an appropriate serializer, such as System.Text.Json.",
    sources: [
      {
        title: "In-box BinaryFormatter implementation removed and always throws",
        url: "https://learn.microsoft.com/en-us/dotnet/core/compatibility/serialization/9.0/binaryformatter-removal",
        accessedAt: "2026-12-02",
      },
    ],
    provenance: { observedAt: "2026-12-02", reviewedAt: "2026-12-02", reviewer: "codex-agent", method: "manual" },
    usage: [
      {
        kind: "call",
        language: "csharp",
        module: "System.Runtime.Serialization.Formatters.Binary",
        targets: ["BinaryFormatter.Serialize", "BinaryFormatter.Deserialize"],
      },
    ],
    "x-usage": { scope: "source" },
  },
] as const;

export const data: RegistryV2 = {
  schemaVersion: "ebb.registry.v2",
  ecosystem: "dotnet",
  freshness: { maxReviewAgeDays: 90 },
  rules: [...rules],
};

export default rules;
