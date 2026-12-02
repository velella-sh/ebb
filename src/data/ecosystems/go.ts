// Generated file - do not edit directly. Run npm run build:ecosystems.
import type { RegistryV2, RegistryV2Rule } from "../../registry.js";

export const ecosystem = "go" as const;

export const rules: readonly RegistryV2Rule[] = [
  {
    id: "go.runtime.end-of-support-1.25",
    ecosystem: "go",
    purl: "pkg:generic/golang",
    vers: "vers:golang/>=1.25.0|<1.26.0",
    event: "end-of-support",
    title: "Go 1.25 is no longer supported",
    summary:
      "The Go release policy supports a major release until two newer major releases exist. Go 1.25 support ended when Go 1.27 was released.",
    severity: "high",
    replacement: "Go 1.26 or later",
    replacements: [
      {
        purl: "pkg:generic/golang",
        name: "Go 1.26",
        kind: "upgrade",
        vers: "vers:golang/>=1.26.0|<1.27.0",
        note: "Use the latest 1.26 patch. This line leaves support when Go 1.28 ships, under Go’s two-release policy.",
      },
    ],
    deadline: "2026-08-19",
    sources: [
      {
        title: "Go release history and support policy",
        url: "https://go.dev/doc/devel/release",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://go.dev/doc/devel/release",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-11-15",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep go.mod, go.work, CI matrices, and container images on one supported Go release.",
        "Check that every dependency's own go directive is compatible with the target toolchain.",
      ],
      steps: [
        {
          id: "update-go-declaration",
          title: "Raise the Go version",
          instructions:
            "Raise the reported `go` or `toolchain` line from Go 1.25 to a supported release (see the replacement), for example with `go get go@<version> toolchain@<version>`.",
          targets: "declaration",
        },
        {
          id: "align-go-surfaces",
          title: "Align other Go version surfaces",
          instructions:
            "Update CI setup-go versions, Dockerfile `golang:` images, and other go.mod or go.work files in the repository so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "go version", purpose: "Confirm the active toolchain is the intended release." },
        { command: "go build ./... && go test ./...", purpose: "Build and test every package on the new release." },
        { command: "go vet ./...", purpose: "Catch problems the newer release reports." },
      ],
    },
  },
  {
    id: "go.runtime.end-of-support-1.24",
    ecosystem: "go",
    purl: "pkg:generic/golang",
    vers: "vers:golang/>=1.24.0|<1.25.0",
    event: "end-of-support",
    title: "Go 1.24 is no longer supported",
    summary:
      "The Go release policy supports a major release until two newer major releases exist. Go 1.24 support ended when Go 1.26 was released.",
    severity: "high",
    replacement: "Go 1.26 or later",
    replacements: [
      {
        purl: "pkg:generic/golang",
        name: "Go 1.26",
        kind: "upgrade",
        vers: "vers:golang/>=1.26.0|<1.27.0",
        note: "Use the latest 1.26 patch. This line leaves support when Go 1.28 ships, under Go’s two-release policy.",
      },
    ],
    deadline: "2026-02-10",
    sources: [
      {
        title: "Go release history and support policy",
        url: "https://go.dev/doc/devel/release",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://go.dev/doc/devel/release",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-11-15",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep go.mod, go.work, CI matrices, and container images on one supported Go release.",
        "Check that every dependency's own go directive is compatible with the target toolchain.",
      ],
      steps: [
        {
          id: "update-go-declaration",
          title: "Raise the Go version",
          instructions:
            "Raise the reported `go` or `toolchain` line from Go 1.24 to a supported release (see the replacement), for example with `go get go@<version> toolchain@<version>`.",
          targets: "declaration",
        },
        {
          id: "align-go-surfaces",
          title: "Align other Go version surfaces",
          instructions:
            "Update CI setup-go versions, Dockerfile `golang:` images, and other go.mod or go.work files in the repository so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "go version", purpose: "Confirm the active toolchain is the intended release." },
        { command: "go build ./... && go test ./...", purpose: "Build and test every package on the new release." },
        { command: "go vet ./...", purpose: "Catch problems the newer release reports." },
      ],
    },
  },
  {
    id: "go.runtime.end-of-support-1.23",
    ecosystem: "go",
    purl: "pkg:generic/golang",
    vers: "vers:golang/>=1.23.0|<1.24.0",
    event: "end-of-support",
    title: "Go 1.23 is no longer supported",
    summary:
      "The Go release policy supports a major release until two newer major releases exist. Go 1.23 support ended when Go 1.25 was released.",
    severity: "high",
    replacement: "Go 1.26 or later",
    replacements: [
      {
        purl: "pkg:generic/golang",
        name: "Go 1.26",
        kind: "upgrade",
        vers: "vers:golang/>=1.26.0|<1.27.0",
        note: "Use the latest 1.26 patch. This line leaves support when Go 1.28 ships, under Go’s two-release policy.",
      },
    ],
    deadline: "2025-08-12",
    sources: [
      {
        title: "Go release history and support policy",
        url: "https://go.dev/doc/devel/release",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://go.dev/doc/devel/release",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-11-15",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep go.mod, go.work, CI matrices, and container images on one supported Go release.",
        "Check that every dependency's own go directive is compatible with the target toolchain.",
      ],
      steps: [
        {
          id: "update-go-declaration",
          title: "Raise the Go version",
          instructions:
            "Raise the reported `go` or `toolchain` line from Go 1.23 to a supported release (see the replacement), for example with `go get go@<version> toolchain@<version>`.",
          targets: "declaration",
        },
        {
          id: "align-go-surfaces",
          title: "Align other Go version surfaces",
          instructions:
            "Update CI setup-go versions, Dockerfile `golang:` images, and other go.mod or go.work files in the repository so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "go version", purpose: "Confirm the active toolchain is the intended release." },
        { command: "go build ./... && go test ./...", purpose: "Build and test every package on the new release." },
        { command: "go vet ./...", purpose: "Catch problems the newer release reports." },
      ],
    },
  },
  {
    id: "go.runtime.end-of-support-1.22",
    ecosystem: "go",
    purl: "pkg:generic/golang",
    vers: "vers:golang/>=1.22.0|<1.23.0",
    event: "end-of-support",
    title: "Go 1.22 is no longer supported",
    summary:
      "The Go release policy supports a major release until two newer major releases exist. Go 1.22 support ended when Go 1.24 was released.",
    severity: "high",
    replacement: "Go 1.26 or later",
    replacements: [
      {
        purl: "pkg:generic/golang",
        name: "Go 1.26",
        kind: "upgrade",
        vers: "vers:golang/>=1.26.0|<1.27.0",
        note: "Use the latest 1.26 patch. This line leaves support when Go 1.28 ships, under Go’s two-release policy.",
      },
    ],
    deadline: "2025-02-11",
    sources: [
      {
        title: "Go release history and support policy",
        url: "https://go.dev/doc/devel/release",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://go.dev/doc/devel/release",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-11-15",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep go.mod, go.work, CI matrices, and container images on one supported Go release.",
        "Check that every dependency's own go directive is compatible with the target toolchain.",
      ],
      steps: [
        {
          id: "update-go-declaration",
          title: "Raise the Go version",
          instructions:
            "Raise the reported `go` or `toolchain` line from Go 1.22 to a supported release (see the replacement), for example with `go get go@<version> toolchain@<version>`.",
          targets: "declaration",
        },
        {
          id: "align-go-surfaces",
          title: "Align other Go version surfaces",
          instructions:
            "Update CI setup-go versions, Dockerfile `golang:` images, and other go.mod or go.work files in the repository so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "go version", purpose: "Confirm the active toolchain is the intended release." },
        { command: "go build ./... && go test ./...", purpose: "Build and test every package on the new release." },
        { command: "go vet ./...", purpose: "Catch problems the newer release reports." },
      ],
    },
  },
  {
    id: "go.runtime.end-of-support-1.21",
    ecosystem: "go",
    purl: "pkg:generic/golang",
    vers: "vers:golang/>=1.21.0|<1.22.0",
    event: "end-of-support",
    title: "Go 1.21 is no longer supported",
    summary:
      "The Go release policy supports a major release until two newer major releases exist. Go 1.21 support ended when Go 1.23 was released.",
    severity: "high",
    replacement: "Go 1.26 or later",
    replacements: [
      {
        purl: "pkg:generic/golang",
        name: "Go 1.26",
        kind: "upgrade",
        vers: "vers:golang/>=1.26.0|<1.27.0",
        note: "Use the latest 1.26 patch. This line leaves support when Go 1.28 ships, under Go’s two-release policy.",
      },
    ],
    deadline: "2024-08-13",
    sources: [
      {
        title: "Go release history and support policy",
        url: "https://go.dev/doc/devel/release",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://go.dev/doc/devel/release",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-11-15",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep go.mod, go.work, CI matrices, and container images on one supported Go release.",
        "Check that every dependency's own go directive is compatible with the target toolchain.",
      ],
      steps: [
        {
          id: "update-go-declaration",
          title: "Raise the Go version",
          instructions:
            "Raise the reported `go` or `toolchain` line from Go 1.21 to a supported release (see the replacement), for example with `go get go@<version> toolchain@<version>`.",
          targets: "declaration",
        },
        {
          id: "align-go-surfaces",
          title: "Align other Go version surfaces",
          instructions:
            "Update CI setup-go versions, Dockerfile `golang:` images, and other go.mod or go.work files in the repository so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "go version", purpose: "Confirm the active toolchain is the intended release." },
        { command: "go build ./... && go test ./...", purpose: "Build and test every package on the new release." },
        { command: "go vet ./...", purpose: "Catch problems the newer release reports." },
      ],
    },
  },
  {
    id: "go.runtime.end-of-support-1.20-and-older",
    ecosystem: "go",
    purl: "pkg:generic/golang",
    vers: "vers:golang/<1.21.0",
    event: "end-of-support",
    title: "Go 1.20 and older are no longer supported",
    summary:
      "The Go release policy supports a major release until two newer major releases exist. Go 1.20 support ended when Go 1.22 was released, and every older release lost support before that.",
    severity: "high",
    replacement: "Go 1.26 or later",
    replacements: [
      {
        purl: "pkg:generic/golang",
        name: "Go 1.26",
        kind: "upgrade",
        vers: "vers:golang/>=1.26.0|<1.27.0",
        note: "Use the latest 1.26 patch. This line leaves support when Go 1.28 ships, under Go’s two-release policy.",
      },
    ],
    deadline: "2024-02-06",
    sources: [
      {
        title: "Go release history and support policy",
        url: "https://go.dev/doc/devel/release",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261017000000/https://go.dev/doc/devel/release",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-11-15",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep go.mod, go.work, CI matrices, and container images on one supported Go release.",
        "Check that every dependency's own go directive is compatible with the target toolchain.",
      ],
      steps: [
        {
          id: "update-go-declaration",
          title: "Raise the Go version",
          instructions:
            "Raise the reported `go` or `toolchain` line from Go 1.20 or older to a supported release (see the replacement), for example with `go get go@<version> toolchain@<version>`.",
          targets: "declaration",
        },
        {
          id: "align-go-surfaces",
          title: "Align other Go version surfaces",
          instructions:
            "Update CI setup-go versions, Dockerfile `golang:` images, and other go.mod or go.work files in the repository so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "go version", purpose: "Confirm the active toolchain is the intended release." },
        { command: "go build ./... && go test ./...", purpose: "Build and test every package on the new release." },
        { command: "go vet ./...", purpose: "Catch problems the newer release reports." },
      ],
    },
  },
  {
    id: "go.module.cloud.google.com.go.pubsub.deprecated",
    ecosystem: "go",
    purl: "pkg:golang/cloud.google.com/go/pubsub",
    vers: "vers:golang/*",
    event: "deprecated",
    title: "cloud.google.com/go/pubsub is deprecated",
    summary:
      'The latest cloud.google.com/go/pubsub module declares: "use cloud.google.com/go/pubsub/v2 instead. This version will be supported with bug fixes and security patches until December 31st, 2026. For migration, see https://github.com/googleapis/google-cloud-go/blob/main/pubsub/MIGRATING.md"',
    severity: "medium",
    replacement: "cloud.google.com/go/pubsub/v2",
    sources: [
      {
        title: "cloud.google.com/go/pubsub v1.51.1 go.mod",
        url: "https://proxy.golang.org/cloud.google.com/go/pubsub/@v/v1.51.1.mod",
        accessedAt: "2026-10-20",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://proxy.golang.org/cloud.google.com/go/pubsub/@v/v1.51.1.mod",
        archivedAt: "2026-10-20",
      },
      {
        title: "Go module deprecation reference",
        url: "https://go.dev/ref/mod#go-mod-file-module-deprecation",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://go.dev/ref/mod#go-mod-file-module-deprecation",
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
        "Keep go.mod and go.sum consistent: after the change no package should still require cloud.google.com/go/pubsub, directly or through a replace directive.",
        "Check cloud.google.com/go/pubsub/v2 for API differences before switching; it may not be a drop-in replacement for every cloud.google.com/go/pubsub call.",
      ],
      steps: [
        {
          id: "replace-module-dependency",
          title: "Replace the deprecated module",
          instructions:
            "Replace the cloud.google.com/go/pubsub requirement with cloud.google.com/go/pubsub/v2 (`go get cloud.google.com/go/pubsub/v2@latest`), then run `go mod tidy`.",
          targets: "declaration",
        },
        {
          id: "migrate-module-usages",
          title: "Migrate imports and calls",
          instructions:
            "Update imports and calls of cloud.google.com/go/pubsub in the reported files to cloud.google.com/go/pubsub/v2.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "go build ./... && go test ./...",
          purpose: "Build and test every package without the deprecated module.",
        },
        {
          command: "go mod tidy && git diff --exit-code go.mod go.sum",
          purpose: "Confirm go.mod and go.sum are tidy after the replacement.",
        },
      ],
    },
  },
  {
    id: "go.module.github.com.cncf.udpa.go.deprecated",
    ecosystem: "go",
    purl: "pkg:golang/github.com/cncf/udpa/go",
    vers: "vers:golang/*",
    event: "deprecated",
    title: "github.com/cncf/udpa/go is deprecated",
    summary: 'The latest github.com/cncf/udpa/go module declares: "use github.com/cncf/xds/go instead."',
    severity: "medium",
    replacement: "github.com/cncf/xds/go",
    sources: [
      {
        title: "github.com/cncf/udpa/go v0.0.0-20220112060539-c52dc94e7fbe go.mod",
        url: "https://proxy.golang.org/github.com/cncf/udpa/go/@v/v0.0.0-20220112060539-c52dc94e7fbe.mod",
        accessedAt: "2026-10-20",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://proxy.golang.org/github.com/cncf/udpa/go/@v/v0.0.0-20220112060539-c52dc94e7fbe.mod",
        archivedAt: "2026-10-20",
      },
      {
        title: "Go module deprecation reference",
        url: "https://go.dev/ref/mod#go-mod-file-module-deprecation",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://go.dev/ref/mod#go-mod-file-module-deprecation",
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
        "Keep go.mod and go.sum consistent: after the change no package should still require github.com/cncf/udpa/go, directly or through a replace directive.",
        "Check github.com/cncf/xds/go for API differences before switching; it may not be a drop-in replacement for every github.com/cncf/udpa/go call.",
      ],
      steps: [
        {
          id: "replace-module-dependency",
          title: "Replace the deprecated module",
          instructions:
            "Replace the github.com/cncf/udpa/go requirement with github.com/cncf/xds/go (`go get github.com/cncf/xds/go@latest`), then run `go mod tidy`.",
          targets: "declaration",
        },
        {
          id: "migrate-module-usages",
          title: "Migrate imports and calls",
          instructions:
            "Update imports and calls of github.com/cncf/udpa/go in the reported files to github.com/cncf/xds/go.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "go build ./... && go test ./...",
          purpose: "Build and test every package without the deprecated module.",
        },
        {
          command: "go mod tidy && git diff --exit-code go.mod go.sum",
          purpose: "Confirm go.mod and go.sum are tidy after the replacement.",
        },
      ],
    },
  },
  {
    id: "go.module.github.com.discord.lilliput.deprecated",
    ecosystem: "go",
    purl: "pkg:golang/github.com/discord/lilliput",
    vers: "vers:golang/*",
    event: "deprecated",
    title: "github.com/discord/lilliput is deprecated",
    summary:
      'The latest github.com/discord/lilliput module declares: "discord/lilliput is unmaintained as of October 2026. There will be no further releases, including for security fixes. See https://github.com/discord/lilliput/issues/303"',
    severity: "medium",
    sources: [
      {
        title: "github.com/discord/lilliput v1.5.1 go.mod",
        url: "https://proxy.golang.org/github.com/discord/lilliput/@v/v1.5.1.mod",
        accessedAt: "2026-10-20",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://proxy.golang.org/github.com/discord/lilliput/@v/v1.5.1.mod",
        archivedAt: "2026-10-20",
      },
      {
        title: "Go module deprecation reference",
        url: "https://go.dev/ref/mod#go-mod-file-module-deprecation",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://go.dev/ref/mod#go-mod-file-module-deprecation",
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
        "Keep go.mod and go.sum consistent: after the change no package should still require github.com/discord/lilliput, directly or through a replace directive.",
        "github.com/discord/lilliput names no replacement module; pick a maintained alternative or accept the risk, and record the decision.",
      ],
      steps: [
        {
          id: "replace-module-dependency",
          title: "Replace the deprecated module",
          instructions:
            "Replace the github.com/discord/lilliput requirement with a maintained alternative that fits how the project uses it, then run `go mod tidy`.",
          targets: "declaration",
        },
        {
          id: "migrate-module-usages",
          title: "Migrate imports and calls",
          instructions:
            "Update imports and calls of github.com/discord/lilliput in the reported files to the chosen alternative.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "go build ./... && go test ./...",
          purpose: "Build and test every package without the deprecated module.",
        },
        {
          command: "go mod tidy && git diff --exit-code go.mod go.sum",
          purpose: "Confirm go.mod and go.sum are tidy after the replacement.",
        },
      ],
    },
  },
  {
    id: "go.module.github.com.golang.protobuf.deprecated",
    ecosystem: "go",
    purl: "pkg:golang/github.com/golang/protobuf",
    vers: "vers:golang/*",
    event: "deprecated",
    title: "github.com/golang/protobuf is deprecated",
    summary:
      'The latest github.com/golang/protobuf module declares: "Use the "google.golang.org/protobuf" module instead."',
    severity: "medium",
    replacement: "google.golang.org/protobuf",
    sources: [
      {
        title: "github.com/golang/protobuf v1.5.4 go.mod",
        url: "https://proxy.golang.org/github.com/golang/protobuf/@v/v1.5.4.mod",
        accessedAt: "2026-10-20",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://proxy.golang.org/github.com/golang/protobuf/@v/v1.5.4.mod",
        archivedAt: "2026-10-20",
      },
      {
        title: "Go module deprecation reference",
        url: "https://go.dev/ref/mod#go-mod-file-module-deprecation",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://go.dev/ref/mod#go-mod-file-module-deprecation",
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
        "Keep go.mod and go.sum consistent: after the change no package should still require github.com/golang/protobuf, directly or through a replace directive.",
        "Check google.golang.org/protobuf for API differences before switching; it may not be a drop-in replacement for every github.com/golang/protobuf call.",
      ],
      steps: [
        {
          id: "replace-module-dependency",
          title: "Replace the deprecated module",
          instructions:
            "Replace the github.com/golang/protobuf requirement with google.golang.org/protobuf (`go get google.golang.org/protobuf@latest`), then run `go mod tidy`.",
          targets: "declaration",
        },
        {
          id: "migrate-module-usages",
          title: "Migrate imports and calls",
          instructions:
            "Update imports and calls of github.com/golang/protobuf in the reported files to google.golang.org/protobuf.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "go build ./... && go test ./...",
          purpose: "Build and test every package without the deprecated module.",
        },
        {
          command: "go mod tidy && git diff --exit-code go.mod go.sum",
          purpose: "Confirm go.mod and go.sum are tidy after the replacement.",
        },
      ],
    },
  },
  {
    id: "go.module.github.com.streadway.amqp.deprecated",
    ecosystem: "go",
    purl: "pkg:golang/github.com/streadway/amqp",
    vers: "vers:golang/*",
    event: "deprecated",
    title: "github.com/streadway/amqp is deprecated",
    summary:
      'The latest github.com/streadway/amqp module declares: "Consider using the github.com/rabbitmq/amqp091-go package instead."',
    severity: "medium",
    replacement: "github.com/rabbitmq/amqp091-go",
    sources: [
      {
        title: "github.com/streadway/amqp v1.1.0 go.mod",
        url: "https://proxy.golang.org/github.com/streadway/amqp/@v/v1.1.0.mod",
        accessedAt: "2026-10-20",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://proxy.golang.org/github.com/streadway/amqp/@v/v1.1.0.mod",
        archivedAt: "2026-10-20",
      },
      {
        title: "Go module deprecation reference",
        url: "https://go.dev/ref/mod#go-mod-file-module-deprecation",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://go.dev/ref/mod#go-mod-file-module-deprecation",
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
        "Keep go.mod and go.sum consistent: after the change no package should still require github.com/streadway/amqp, directly or through a replace directive.",
        "Check github.com/rabbitmq/amqp091-go for API differences before switching; it may not be a drop-in replacement for every github.com/streadway/amqp call.",
      ],
      steps: [
        {
          id: "replace-module-dependency",
          title: "Replace the deprecated module",
          instructions:
            "Replace the github.com/streadway/amqp requirement with github.com/rabbitmq/amqp091-go (`go get github.com/rabbitmq/amqp091-go@latest`), then run `go mod tidy`.",
          targets: "declaration",
        },
        {
          id: "migrate-module-usages",
          title: "Migrate imports and calls",
          instructions:
            "Update imports and calls of github.com/streadway/amqp in the reported files to github.com/rabbitmq/amqp091-go.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "go build ./... && go test ./...",
          purpose: "Build and test every package without the deprecated module.",
        },
        {
          command: "go mod tidy && git diff --exit-code go.mod go.sum",
          purpose: "Confirm go.mod and go.sum are tidy after the replacement.",
        },
      ],
    },
  },
  {
    id: "go.module.go.opentelemetry.io.otel.exporters.zipkin.deprecated",
    ecosystem: "go",
    purl: "pkg:golang/go.opentelemetry.io/otel/exporters/zipkin",
    vers: "vers:golang/*",
    event: "deprecated",
    title: "go.opentelemetry.io/otel/exporters/zipkin is deprecated",
    summary:
      'The latest go.opentelemetry.io/otel/exporters/zipkin module declares: "The zipkin exporter is deprecated and will be removed in early 2027. See the blog post "Deprecating Zipkin Exporter": https://opentelemetry.io/blog/2025/deprecating-zipkin-exporters/"',
    severity: "medium",
    sources: [
      {
        title: "go.opentelemetry.io/otel/exporters/zipkin v1.47.0 go.mod",
        url: "https://proxy.golang.org/go.opentelemetry.io/otel/exporters/zipkin/@v/v1.47.0.mod",
        accessedAt: "2026-10-20",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://proxy.golang.org/go.opentelemetry.io/otel/exporters/zipkin/@v/v1.47.0.mod",
        archivedAt: "2026-10-20",
      },
      {
        title: "Go module deprecation reference",
        url: "https://go.dev/ref/mod#go-mod-file-module-deprecation",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://go.dev/ref/mod#go-mod-file-module-deprecation",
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
        "Keep go.mod and go.sum consistent: after the change no package should still require go.opentelemetry.io/otel/exporters/zipkin, directly or through a replace directive.",
        "go.opentelemetry.io/otel/exporters/zipkin names no replacement module; pick a maintained alternative or accept the risk, and record the decision.",
      ],
      steps: [
        {
          id: "replace-module-dependency",
          title: "Replace the deprecated module",
          instructions:
            "Replace the go.opentelemetry.io/otel/exporters/zipkin requirement with a maintained alternative that fits how the project uses it, then run `go mod tidy`.",
          targets: "declaration",
        },
        {
          id: "migrate-module-usages",
          title: "Migrate imports and calls",
          instructions:
            "Update imports and calls of go.opentelemetry.io/otel/exporters/zipkin in the reported files to the chosen alternative.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "go build ./... && go test ./...",
          purpose: "Build and test every package without the deprecated module.",
        },
        {
          command: "go mod tidy && git diff --exit-code go.mod go.sum",
          purpose: "Confirm go.mod and go.sum are tidy after the replacement.",
        },
      ],
    },
  },
  {
    id: "go.api.io-ioutil.deprecated",
    ecosystem: "go",
    purl: "pkg:generic/golang",
    vers: "vers:golang/>=1.16.0",
    event: "deprecated",
    title: "The io/ioutil package is deprecated",
    summary:
      "Go 1.16 deprecated io/ioutil. The package remains available, and Go lists replacement exports in io and os.",
    severity: "medium",
    replacement: "Use the corresponding io or os function listed in the Go 1.16 release notes.",
    sources: [
      {
        title: "Go 1.16 release notes: Deprecation of io/ioutil",
        url: "https://go.dev/doc/go1.16#ioutil",
        accessedAt: "2026-12-02",
      },
    ],
    provenance: { observedAt: "2026-12-02", reviewedAt: "2026-12-02", reviewer: "codex-agent", method: "manual" },
    usage: [{ kind: "import", language: "go", module: "io/ioutil" }],
    "x-usage": { scope: "source" },
  },
  {
    id: "go.godebug.asynctimerchan.removed",
    ecosystem: "go",
    purl: "pkg:generic/golang",
    vers: "vers:golang/>=1.27.0",
    event: "removed",
    title: "The asynctimerchan GODEBUG setting is removed",
    summary:
      "Go 1.27 removed asynctimerchan. Timer channels created by package time now always use synchronous behavior.",
    severity: "high",
    replacement: "Remove the setting and verify timer code with synchronous timer channels.",
    sources: [
      { title: "Go 1.27 release notes: Runtime", url: "https://go.dev/doc/go1.27#runtime", accessedAt: "2026-12-02" },
    ],
    provenance: { observedAt: "2026-12-02", reviewedAt: "2026-12-02", reviewer: "codex-agent", method: "manual" },
    usage: [
      { kind: "config-key", language: "go", key: "asynctimerchan" },
      { kind: "config-key", language: "go", key: "GODEBUG", valueIncludes: "asynctimerchan=" },
    ],
    "x-usage": { scope: "source" },
  },
] as const;

export const data: RegistryV2 = {
  schemaVersion: "ebb.registry.v2",
  ecosystem: "go",
  freshness: { maxReviewAgeDays: 180 },
  rules: [...rules],
};

export default rules;
