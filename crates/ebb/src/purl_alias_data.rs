//! Ported from `src/purl-alias-data.ts`: the runtime subset of `registry/aliases.json`.

/// `(canonical, legacy)` pairs.
pub const CANONICAL_ALIASES: [(&str, &str); 16] = [
    (
        "pkg:generic/azure-kubernetes-service",
        "pkg:generic/azure-aks",
    ),
    ("pkg:github/oven-sh/bun", "pkg:generic/bun"),
    ("pkg:github/denoland/deno", "pkg:generic/deno"),
    ("pkg:github/elixir-lang/elixir", "pkg:generic/elixir"),
    ("pkg:github/erlang/otp", "pkg:generic/erlang"),
    (
        "pkg:generic/google-kubernetes-engine",
        "pkg:generic/google-gke",
    ),
    ("pkg:github/helm/helm", "pkg:generic/helm"),
    ("pkg:github/kubernetes/kubernetes", "pkg:generic/kubernetes"),
    ("pkg:github/nodejs/node", "pkg:generic/nodejs"),
    ("pkg:github/powershell/powershell", "pkg:generic/powershell"),
    ("pkg:github/python/cpython", "pkg:generic/python"),
    ("pkg:github/redis/redis", "pkg:generic/redis"),
    ("pkg:github/ruby/ruby", "pkg:generic/ruby"),
    ("pkg:github/rust-lang/rust", "pkg:generic/rust"),
    ("pkg:github/sbt/sbt", "pkg:generic/sbt"),
    ("pkg:github/hashicorp/terraform", "pkg:generic/terraform"),
];
