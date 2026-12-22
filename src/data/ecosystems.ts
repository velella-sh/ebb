/**
 * Canonical list of ecosystems bundled with Ebb.
 *
 * @module
 */

export const BUNDLED_ECOSYSTEMS = [
  "ai-models",
  "android",
  "ci-images",
  "container",
  "cpp",
  "dart",
  "database",
  "deno",
  "distro",
  "dotnet",
  "elixir",
  "github-actions",
  "go",
  "haskell",
  "helm-charts",
  "infrastructure",
  "java",
  "kubernetes",
  "nodejs",
  "npm",
  "osv",
  "php",
  "python",
  "ruby",
  "rust",
  "scala",
  "serverless",
  "shell",
  "swift",
  "terraform",
] as const;

export type BundledEcosystem = (typeof BUNDLED_ECOSYSTEMS)[number];
