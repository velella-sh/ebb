// Generated file - do not edit directly. Run npm run build:ecosystems.
import type { RegistryV2, RegistryV2Rule } from "../../registry.js";

export const ecosystem = "ruby" as const;

export const rules: readonly RegistryV2Rule[] = [
  {
    id: "ruby.runtime.eol-3.3",
    ecosystem: "ruby",
    purl: "pkg:generic/ruby",
    vers: "vers:gem/>=3.3.0|<3.4.0",
    event: "scheduled-end-of-life",
    title: "Ruby 3.3 reaches end-of-life on 2027-03-31",
    summary:
      "The Ruby maintenance branches page lists Ruby 3.3 EOL as 2027-03-31 (expected). The branch is in security maintenance until then and will stop receiving fixes afterward.",
    severity: "low",
    replacement: "Ruby 3.4 or later",
    replacements: [
      {
        purl: "pkg:generic/ruby",
        name: "Ruby 3.4",
        kind: "upgrade",
        vers: "vers:gem/>=3.4.0|<3.5.0",
        note: "Ruby 3.4 is the oldest line in normal maintenance. Ruby 3.3 is in legacy maintenance and the Ebb registry records its normal-support cutoff.",
      },
    ],
    deadline: "2027-03-31",
    "x-ruby": { estimated: true },
    sources: [
      {
        title: "Ruby maintenance branches",
        url: "https://www.ruby-lang.org/en/downloads/branches/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-11-15",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      method: "manual",
      reviewers: ["codex-agent"],
    },
    migration: {
      constraints: [
        "Keep .ruby-version, .tool-versions, the Gemfile ruby directive, Gemfile.lock RUBY VERSION, gemspec required_ruby_version, CI matrices, and container images on one supported Ruby branch.",
        "Confirm gems with native extensions build on the target Ruby and reinstall bundled gems.",
      ],
      steps: [
        {
          id: "update-ruby-declaration",
          title: "Raise the Ruby version",
          instructions:
            "Change the reported declaration from Ruby 3.2 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-ruby-surfaces",
          title: "Align other Ruby version surfaces",
          instructions:
            "Update CI setup-ruby versions, Dockerfile `ruby:` images, the Gemfile ruby directive, Gemfile.lock, and gemspec required_ruby_version so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "ruby --version", purpose: "Confirm the active runtime is the intended release." },
        { command: "bundle install", purpose: "Re-resolve and install gems on the new Ruby." },
        { command: "bundle exec rake test", purpose: "Run the test suite on the new Ruby." },
      ],
    },
  },
  {
    id: "ruby.runtime.eol-3.2",
    ecosystem: "ruby",
    purl: "pkg:generic/ruby",
    vers: "vers:gem/>=3.2.0|<3.3.0",
    event: "end-of-life",
    title: "Ruby 3.2 is end-of-life",
    summary:
      "The Ruby maintenance branches page marks Ruby 3.2 as eol: normal maintenance ended on 2025-04-01 and the branch reached end-of-life on 2026-04-01.",
    severity: "high",
    replacement: "Ruby 3.4 or later",
    replacements: [
      {
        purl: "pkg:generic/ruby",
        name: "Ruby 3.4",
        kind: "upgrade",
        vers: "vers:gem/>=3.4.0|<3.5.0",
        note: "Ruby 3.4 is the oldest line in normal maintenance. Ruby 3.3 is in legacy maintenance and the Ebb registry records its normal-support cutoff.",
      },
    ],
    deadline: "2026-04-01",
    sources: [
      {
        title: "Ruby maintenance branches",
        url: "https://www.ruby-lang.org/en/downloads/branches/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261018000000/https://www.ruby-lang.org/en/downloads/branches/",
        archivedAt: "2026-10-18",
      },
    ],
    provenance: {
      observedAt: "2026-10-18",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep .ruby-version, .tool-versions, the Gemfile ruby directive, Gemfile.lock RUBY VERSION, gemspec required_ruby_version, CI matrices, and container images on one supported Ruby branch.",
        "Confirm gems with native extensions build on the target Ruby and reinstall bundled gems.",
      ],
      steps: [
        {
          id: "update-ruby-declaration",
          title: "Raise the Ruby version",
          instructions:
            "Change the reported declaration from Ruby 3.2 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-ruby-surfaces",
          title: "Align other Ruby version surfaces",
          instructions:
            "Update CI setup-ruby versions, Dockerfile `ruby:` images, the Gemfile ruby directive, Gemfile.lock, and gemspec required_ruby_version so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "ruby --version", purpose: "Confirm the active runtime is the intended release." },
        { command: "bundle install", purpose: "Re-resolve and install gems on the new Ruby." },
        { command: "bundle exec rake test", purpose: "Run the test suite on the new Ruby." },
      ],
    },
  },
  {
    id: "ruby.runtime.eol-3.1",
    ecosystem: "ruby",
    purl: "pkg:generic/ruby",
    vers: "vers:gem/>=3.1.0|<3.2.0",
    event: "end-of-life",
    title: "Ruby 3.1 is end-of-life",
    summary:
      "The Ruby maintenance branches page marks Ruby 3.1 as eol: normal maintenance ended on 2024-04-01 and the branch reached end-of-life on 2025-03-26.",
    severity: "high",
    replacement: "Ruby 3.4 or later",
    replacements: [
      {
        purl: "pkg:generic/ruby",
        name: "Ruby 3.4",
        kind: "upgrade",
        vers: "vers:gem/>=3.4.0|<3.5.0",
        note: "Ruby 3.4 is the oldest line in normal maintenance. Ruby 3.3 is in legacy maintenance and the Ebb registry records its normal-support cutoff.",
      },
    ],
    deadline: "2025-03-26",
    sources: [
      {
        title: "Ruby maintenance branches",
        url: "https://www.ruby-lang.org/en/downloads/branches/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261018000000/https://www.ruby-lang.org/en/downloads/branches/",
        archivedAt: "2026-10-18",
      },
    ],
    provenance: {
      observedAt: "2026-10-18",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep .ruby-version, .tool-versions, the Gemfile ruby directive, Gemfile.lock RUBY VERSION, gemspec required_ruby_version, CI matrices, and container images on one supported Ruby branch.",
        "Confirm gems with native extensions build on the target Ruby and reinstall bundled gems.",
      ],
      steps: [
        {
          id: "update-ruby-declaration",
          title: "Raise the Ruby version",
          instructions:
            "Change the reported declaration from Ruby 3.1 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-ruby-surfaces",
          title: "Align other Ruby version surfaces",
          instructions:
            "Update CI setup-ruby versions, Dockerfile `ruby:` images, the Gemfile ruby directive, Gemfile.lock, and gemspec required_ruby_version so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "ruby --version", purpose: "Confirm the active runtime is the intended release." },
        { command: "bundle install", purpose: "Re-resolve and install gems on the new Ruby." },
        { command: "bundle exec rake test", purpose: "Run the test suite on the new Ruby." },
      ],
    },
  },
  {
    id: "ruby.runtime.eol-3.0",
    ecosystem: "ruby",
    purl: "pkg:generic/ruby",
    vers: "vers:gem/>=3.0.0|<3.1.0",
    event: "end-of-life",
    title: "Ruby 3.0 is end-of-life",
    summary:
      "The Ruby maintenance branches page marks Ruby 3.0 as eol: normal maintenance ended on 2023-04-01 and the branch reached end-of-life on 2024-04-23.",
    severity: "high",
    replacement: "Ruby 3.4 or later",
    replacements: [
      {
        purl: "pkg:generic/ruby",
        name: "Ruby 3.4",
        kind: "upgrade",
        vers: "vers:gem/>=3.4.0|<3.5.0",
        note: "Ruby 3.4 is the oldest line in normal maintenance. Ruby 3.3 is in legacy maintenance and the Ebb registry records its normal-support cutoff.",
      },
    ],
    deadline: "2024-04-23",
    sources: [
      {
        title: "Ruby maintenance branches",
        url: "https://www.ruby-lang.org/en/downloads/branches/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261018000000/https://www.ruby-lang.org/en/downloads/branches/",
        archivedAt: "2026-10-18",
      },
    ],
    provenance: {
      observedAt: "2026-10-18",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep .ruby-version, .tool-versions, the Gemfile ruby directive, Gemfile.lock RUBY VERSION, gemspec required_ruby_version, CI matrices, and container images on one supported Ruby branch.",
        "Confirm gems with native extensions build on the target Ruby and reinstall bundled gems.",
      ],
      steps: [
        {
          id: "update-ruby-declaration",
          title: "Raise the Ruby version",
          instructions:
            "Change the reported declaration from Ruby 3.0 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-ruby-surfaces",
          title: "Align other Ruby version surfaces",
          instructions:
            "Update CI setup-ruby versions, Dockerfile `ruby:` images, the Gemfile ruby directive, Gemfile.lock, and gemspec required_ruby_version so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "ruby --version", purpose: "Confirm the active runtime is the intended release." },
        { command: "bundle install", purpose: "Re-resolve and install gems on the new Ruby." },
        { command: "bundle exec rake test", purpose: "Run the test suite on the new Ruby." },
      ],
    },
  },
  {
    id: "ruby.runtime.eol-2.7",
    ecosystem: "ruby",
    purl: "pkg:generic/ruby",
    vers: "vers:gem/>=2.7.0|<3.0.0",
    event: "end-of-life",
    title: "Ruby 2.7 is end-of-life",
    summary:
      "The Ruby maintenance branches page marks Ruby 2.7 as eol: normal maintenance ended on 2022-04-01 and the branch reached end-of-life on 2023-03-31.",
    severity: "high",
    replacement: "Ruby 3.4 or later",
    replacements: [
      {
        purl: "pkg:generic/ruby",
        name: "Ruby 3.4",
        kind: "upgrade",
        vers: "vers:gem/>=3.4.0|<3.5.0",
        note: "Ruby 3.4 is the oldest line in normal maintenance. Ruby 3.3 is in legacy maintenance and the Ebb registry records its normal-support cutoff.",
      },
    ],
    deadline: "2023-03-31",
    sources: [
      {
        title: "Ruby maintenance branches",
        url: "https://www.ruby-lang.org/en/downloads/branches/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261018000000/https://www.ruby-lang.org/en/downloads/branches/",
        archivedAt: "2026-10-18",
      },
    ],
    provenance: {
      observedAt: "2026-10-18",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep .ruby-version, .tool-versions, the Gemfile ruby directive, Gemfile.lock RUBY VERSION, gemspec required_ruby_version, CI matrices, and container images on one supported Ruby branch.",
        "Confirm gems with native extensions build on the target Ruby and reinstall bundled gems.",
      ],
      steps: [
        {
          id: "update-ruby-declaration",
          title: "Raise the Ruby version",
          instructions:
            "Change the reported declaration from Ruby 2.7 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-ruby-surfaces",
          title: "Align other Ruby version surfaces",
          instructions:
            "Update CI setup-ruby versions, Dockerfile `ruby:` images, the Gemfile ruby directive, Gemfile.lock, and gemspec required_ruby_version so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "ruby --version", purpose: "Confirm the active runtime is the intended release." },
        { command: "bundle install", purpose: "Re-resolve and install gems on the new Ruby." },
        { command: "bundle exec rake test", purpose: "Run the test suite on the new Ruby." },
      ],
    },
  },
  {
    id: "ruby.runtime.eol-2.6",
    ecosystem: "ruby",
    purl: "pkg:generic/ruby",
    vers: "vers:gem/>=2.6.0|<2.7.0",
    event: "end-of-life",
    title: "Ruby 2.6 is end-of-life",
    summary:
      "The Ruby maintenance branches page marks Ruby 2.6 as eol: normal maintenance ended on 2021-04-01 and the branch reached end-of-life on 2022-04-12.",
    severity: "high",
    replacement: "Ruby 3.4 or later",
    replacements: [
      {
        purl: "pkg:generic/ruby",
        name: "Ruby 3.4",
        kind: "upgrade",
        vers: "vers:gem/>=3.4.0|<3.5.0",
        note: "Ruby 3.4 is the oldest line in normal maintenance. Ruby 3.3 is in legacy maintenance and the Ebb registry records its normal-support cutoff.",
      },
    ],
    deadline: "2022-04-12",
    sources: [
      {
        title: "Ruby maintenance branches",
        url: "https://www.ruby-lang.org/en/downloads/branches/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://www.ruby-lang.org/en/downloads/branches/",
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
        "Keep .ruby-version, .tool-versions, the Gemfile ruby directive, Gemfile.lock RUBY VERSION, gemspec required_ruby_version, CI matrices, and container images on one supported Ruby branch.",
        "Confirm gems with native extensions build on the target Ruby and reinstall bundled gems.",
      ],
      steps: [
        {
          id: "update-ruby-declaration",
          title: "Raise the Ruby version",
          instructions:
            "Change the reported declaration from Ruby 2.6 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-ruby-surfaces",
          title: "Align other Ruby version surfaces",
          instructions:
            "Update CI setup-ruby versions, Dockerfile `ruby:` images, the Gemfile ruby directive, Gemfile.lock, and gemspec required_ruby_version so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "ruby --version", purpose: "Confirm the active runtime is the intended release." },
        { command: "bundle install", purpose: "Re-resolve and install gems on the new Ruby." },
        { command: "bundle exec rake test", purpose: "Run the test suite on the new Ruby." },
      ],
    },
  },
  {
    id: "ruby.runtime.eol-2.5",
    ecosystem: "ruby",
    purl: "pkg:generic/ruby",
    vers: "vers:gem/>=2.5.0|<2.6.0",
    event: "end-of-life",
    title: "Ruby 2.5 is end-of-life",
    summary:
      "The Ruby maintenance branches page marks Ruby 2.5 as eol: normal maintenance ended on 2020-04-01 and the branch reached end-of-life on 2021-04-05.",
    severity: "high",
    replacement: "Ruby 3.4 or later",
    replacements: [
      {
        purl: "pkg:generic/ruby",
        name: "Ruby 3.4",
        kind: "upgrade",
        vers: "vers:gem/>=3.4.0|<3.5.0",
        note: "Ruby 3.4 is the oldest line in normal maintenance. Ruby 3.3 is in legacy maintenance and the Ebb registry records its normal-support cutoff.",
      },
    ],
    deadline: "2021-04-05",
    sources: [
      {
        title: "Ruby maintenance branches",
        url: "https://www.ruby-lang.org/en/downloads/branches/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://www.ruby-lang.org/en/downloads/branches/",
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
        "Keep .ruby-version, .tool-versions, the Gemfile ruby directive, Gemfile.lock RUBY VERSION, gemspec required_ruby_version, CI matrices, and container images on one supported Ruby branch.",
        "Confirm gems with native extensions build on the target Ruby and reinstall bundled gems.",
      ],
      steps: [
        {
          id: "update-ruby-declaration",
          title: "Raise the Ruby version",
          instructions:
            "Change the reported declaration from Ruby 2.5 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-ruby-surfaces",
          title: "Align other Ruby version surfaces",
          instructions:
            "Update CI setup-ruby versions, Dockerfile `ruby:` images, the Gemfile ruby directive, Gemfile.lock, and gemspec required_ruby_version so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "ruby --version", purpose: "Confirm the active runtime is the intended release." },
        { command: "bundle install", purpose: "Re-resolve and install gems on the new Ruby." },
        { command: "bundle exec rake test", purpose: "Run the test suite on the new Ruby." },
      ],
    },
  },
  {
    id: "ruby.runtime.eol-2.4",
    ecosystem: "ruby",
    purl: "pkg:generic/ruby",
    vers: "vers:gem/>=2.4.0|<2.5.0",
    event: "end-of-life",
    title: "Ruby 2.4 is end-of-life",
    summary:
      "The Ruby maintenance branches page marks Ruby 2.4 as eol: normal maintenance ended on 2019-04-01 and the branch reached end-of-life on 2020-03-31.",
    severity: "high",
    replacement: "Ruby 3.4 or later",
    replacements: [
      {
        purl: "pkg:generic/ruby",
        name: "Ruby 3.4",
        kind: "upgrade",
        vers: "vers:gem/>=3.4.0|<3.5.0",
        note: "Ruby 3.4 is the oldest line in normal maintenance. Ruby 3.3 is in legacy maintenance and the Ebb registry records its normal-support cutoff.",
      },
    ],
    deadline: "2020-03-31",
    sources: [
      {
        title: "Ruby maintenance branches",
        url: "https://www.ruby-lang.org/en/downloads/branches/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://www.ruby-lang.org/en/downloads/branches/",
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
        "Keep .ruby-version, .tool-versions, the Gemfile ruby directive, Gemfile.lock RUBY VERSION, gemspec required_ruby_version, CI matrices, and container images on one supported Ruby branch.",
        "Confirm gems with native extensions build on the target Ruby and reinstall bundled gems.",
      ],
      steps: [
        {
          id: "update-ruby-declaration",
          title: "Raise the Ruby version",
          instructions:
            "Change the reported declaration from Ruby 2.4 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-ruby-surfaces",
          title: "Align other Ruby version surfaces",
          instructions:
            "Update CI setup-ruby versions, Dockerfile `ruby:` images, the Gemfile ruby directive, Gemfile.lock, and gemspec required_ruby_version so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "ruby --version", purpose: "Confirm the active runtime is the intended release." },
        { command: "bundle install", purpose: "Re-resolve and install gems on the new Ruby." },
        { command: "bundle exec rake test", purpose: "Run the test suite on the new Ruby." },
      ],
    },
  },
  {
    id: "ruby.runtime.eol-2.3",
    ecosystem: "ruby",
    purl: "pkg:generic/ruby",
    vers: "vers:gem/>=2.3.0|<2.4.0",
    event: "end-of-life",
    title: "Ruby 2.3 is end-of-life",
    summary:
      "The Ruby maintenance branches page marks Ruby 2.3 as eol: normal maintenance ended on 2018-03-28 and the branch reached end-of-life on 2019-03-31.",
    severity: "high",
    replacement: "Ruby 3.4 or later",
    replacements: [
      {
        purl: "pkg:generic/ruby",
        name: "Ruby 3.4",
        kind: "upgrade",
        vers: "vers:gem/>=3.4.0|<3.5.0",
        note: "Ruby 3.4 is the oldest line in normal maintenance. Ruby 3.3 is in legacy maintenance and the Ebb registry records its normal-support cutoff.",
      },
    ],
    deadline: "2019-03-31",
    sources: [
      {
        title: "Ruby maintenance branches",
        url: "https://www.ruby-lang.org/en/downloads/branches/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://www.ruby-lang.org/en/downloads/branches/",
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
        "Keep .ruby-version, .tool-versions, the Gemfile ruby directive, Gemfile.lock RUBY VERSION, gemspec required_ruby_version, CI matrices, and container images on one supported Ruby branch.",
        "Confirm gems with native extensions build on the target Ruby and reinstall bundled gems.",
      ],
      steps: [
        {
          id: "update-ruby-declaration",
          title: "Raise the Ruby version",
          instructions:
            "Change the reported declaration from Ruby 2.3 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-ruby-surfaces",
          title: "Align other Ruby version surfaces",
          instructions:
            "Update CI setup-ruby versions, Dockerfile `ruby:` images, the Gemfile ruby directive, Gemfile.lock, and gemspec required_ruby_version so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "ruby --version", purpose: "Confirm the active runtime is the intended release." },
        { command: "bundle install", purpose: "Re-resolve and install gems on the new Ruby." },
        { command: "bundle exec rake test", purpose: "Run the test suite on the new Ruby." },
      ],
    },
  },
  {
    id: "ruby.runtime.eol-2.2",
    ecosystem: "ruby",
    purl: "pkg:generic/ruby",
    vers: "vers:gem/>=2.2.0|<2.3.0",
    event: "end-of-life",
    title: "Ruby 2.2 is end-of-life",
    summary:
      "The Ruby maintenance branches page marks Ruby 2.2 as eol: normal maintenance ended on 2017-03-28 and the branch reached end-of-life on 2018-03-31.",
    severity: "high",
    replacement: "Ruby 3.4 or later",
    replacements: [
      {
        purl: "pkg:generic/ruby",
        name: "Ruby 3.4",
        kind: "upgrade",
        vers: "vers:gem/>=3.4.0|<3.5.0",
        note: "Ruby 3.4 is the oldest line in normal maintenance. Ruby 3.3 is in legacy maintenance and the Ebb registry records its normal-support cutoff.",
      },
    ],
    deadline: "2018-03-31",
    sources: [
      {
        title: "Ruby maintenance branches",
        url: "https://www.ruby-lang.org/en/downloads/branches/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://www.ruby-lang.org/en/downloads/branches/",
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
        "Keep .ruby-version, .tool-versions, the Gemfile ruby directive, Gemfile.lock RUBY VERSION, gemspec required_ruby_version, CI matrices, and container images on one supported Ruby branch.",
        "Confirm gems with native extensions build on the target Ruby and reinstall bundled gems.",
      ],
      steps: [
        {
          id: "update-ruby-declaration",
          title: "Raise the Ruby version",
          instructions:
            "Change the reported declaration from Ruby 2.2 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-ruby-surfaces",
          title: "Align other Ruby version surfaces",
          instructions:
            "Update CI setup-ruby versions, Dockerfile `ruby:` images, the Gemfile ruby directive, Gemfile.lock, and gemspec required_ruby_version so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "ruby --version", purpose: "Confirm the active runtime is the intended release." },
        { command: "bundle install", purpose: "Re-resolve and install gems on the new Ruby." },
        { command: "bundle exec rake test", purpose: "Run the test suite on the new Ruby." },
      ],
    },
  },
  {
    id: "ruby.runtime.eol-2.1",
    ecosystem: "ruby",
    purl: "pkg:generic/ruby",
    vers: "vers:gem/>=2.1.0|<2.2.0",
    event: "end-of-life",
    title: "Ruby 2.1 is end-of-life",
    summary:
      "The Ruby maintenance branches page marks Ruby 2.1 as eol: normal maintenance ended on 2016-03-31 and the branch reached end-of-life on 2017-03-31.",
    severity: "high",
    replacement: "Ruby 3.4 or later",
    replacements: [
      {
        purl: "pkg:generic/ruby",
        name: "Ruby 3.4",
        kind: "upgrade",
        vers: "vers:gem/>=3.4.0|<3.5.0",
        note: "Ruby 3.4 is the oldest line in normal maintenance. Ruby 3.3 is in legacy maintenance and the Ebb registry records its normal-support cutoff.",
      },
    ],
    deadline: "2017-03-31",
    sources: [
      {
        title: "Ruby maintenance branches",
        url: "https://www.ruby-lang.org/en/downloads/branches/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://www.ruby-lang.org/en/downloads/branches/",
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
        "Keep .ruby-version, .tool-versions, the Gemfile ruby directive, Gemfile.lock RUBY VERSION, gemspec required_ruby_version, CI matrices, and container images on one supported Ruby branch.",
        "Confirm gems with native extensions build on the target Ruby and reinstall bundled gems.",
      ],
      steps: [
        {
          id: "update-ruby-declaration",
          title: "Raise the Ruby version",
          instructions:
            "Change the reported declaration from Ruby 2.1 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-ruby-surfaces",
          title: "Align other Ruby version surfaces",
          instructions:
            "Update CI setup-ruby versions, Dockerfile `ruby:` images, the Gemfile ruby directive, Gemfile.lock, and gemspec required_ruby_version so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "ruby --version", purpose: "Confirm the active runtime is the intended release." },
        { command: "bundle install", purpose: "Re-resolve and install gems on the new Ruby." },
        { command: "bundle exec rake test", purpose: "Run the test suite on the new Ruby." },
      ],
    },
  },
  {
    id: "ruby.runtime.eol-2.0.0",
    ecosystem: "ruby",
    purl: "pkg:generic/ruby",
    vers: "vers:gem/>=2.0.0|<2.1.0",
    event: "end-of-life",
    title: "Ruby 2.0.0 is end-of-life",
    summary:
      "The Ruby maintenance branches page marks Ruby 2.0.0 as eol: normal maintenance ended on 2016-02-24 and the branch reached end-of-life on 2016-02-24.",
    severity: "high",
    replacement: "Ruby 3.4 or later",
    replacements: [
      {
        purl: "pkg:generic/ruby",
        name: "Ruby 3.4",
        kind: "upgrade",
        vers: "vers:gem/>=3.4.0|<3.5.0",
        note: "Ruby 3.4 is the oldest line in normal maintenance. Ruby 3.3 is in legacy maintenance and the Ebb registry records its normal-support cutoff.",
      },
    ],
    deadline: "2016-02-24",
    sources: [
      {
        title: "Ruby maintenance branches",
        url: "https://www.ruby-lang.org/en/downloads/branches/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://www.ruby-lang.org/en/downloads/branches/",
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
        "Keep .ruby-version, .tool-versions, the Gemfile ruby directive, Gemfile.lock RUBY VERSION, gemspec required_ruby_version, CI matrices, and container images on one supported Ruby branch.",
        "Confirm gems with native extensions build on the target Ruby and reinstall bundled gems.",
      ],
      steps: [
        {
          id: "update-ruby-declaration",
          title: "Raise the Ruby version",
          instructions:
            "Change the reported declaration from Ruby 2.0.0 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-ruby-surfaces",
          title: "Align other Ruby version surfaces",
          instructions:
            "Update CI setup-ruby versions, Dockerfile `ruby:` images, the Gemfile ruby directive, Gemfile.lock, and gemspec required_ruby_version so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "ruby --version", purpose: "Confirm the active runtime is the intended release." },
        { command: "bundle install", purpose: "Re-resolve and install gems on the new Ruby." },
        { command: "bundle exec rake test", purpose: "Run the test suite on the new Ruby." },
      ],
    },
  },
  {
    id: "ruby.runtime.eol-1.9.3",
    ecosystem: "ruby",
    purl: "pkg:generic/ruby",
    vers: "vers:gem/>=1.9.3|<2.0.0",
    event: "end-of-life",
    title: "Ruby 1.9.3 is end-of-life",
    summary:
      "The Ruby maintenance branches page marks Ruby 1.9.3 as eol: normal maintenance ended on 2014-02-24 and the branch reached end-of-life on 2015-02-23.",
    severity: "high",
    replacement: "Ruby 3.4 or later",
    replacements: [
      {
        purl: "pkg:generic/ruby",
        name: "Ruby 3.4",
        kind: "upgrade",
        vers: "vers:gem/>=3.4.0|<3.5.0",
        note: "Ruby 3.4 is the oldest line in normal maintenance. Ruby 3.3 is in legacy maintenance and the Ebb registry records its normal-support cutoff.",
      },
    ],
    deadline: "2015-02-23",
    sources: [
      {
        title: "Ruby maintenance branches",
        url: "https://www.ruby-lang.org/en/downloads/branches/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://www.ruby-lang.org/en/downloads/branches/",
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
        "Keep .ruby-version, .tool-versions, the Gemfile ruby directive, Gemfile.lock RUBY VERSION, gemspec required_ruby_version, CI matrices, and container images on one supported Ruby branch.",
        "Confirm gems with native extensions build on the target Ruby and reinstall bundled gems.",
      ],
      steps: [
        {
          id: "update-ruby-declaration",
          title: "Raise the Ruby version",
          instructions:
            "Change the reported declaration from Ruby 1.9.3 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-ruby-surfaces",
          title: "Align other Ruby version surfaces",
          instructions:
            "Update CI setup-ruby versions, Dockerfile `ruby:` images, the Gemfile ruby directive, Gemfile.lock, and gemspec required_ruby_version so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "ruby --version", purpose: "Confirm the active runtime is the intended release." },
        { command: "bundle install", purpose: "Re-resolve and install gems on the new Ruby." },
        { command: "bundle exec rake test", purpose: "Run the test suite on the new Ruby." },
      ],
    },
  },
  {
    id: "ruby.gem.rails-7.2.end-of-life",
    ecosystem: "ruby",
    purl: "pkg:gem/rails",
    vers: "vers:gem/>=7.2.0|<8.0.0",
    event: "end-of-life",
    title: "Rails 7.2 is end-of-life",
    summary:
      "The Rails maintenance policy no longer lists Rails 7.2.x as supported. The Rails end-of-support announcement set its security support deadline to 2026-08-09.",
    severity: "high",
    replacement: "Rails 8.1.x",
    replacements: [
      {
        purl: "pkg:gem/rails",
        name: "Rails 8.1",
        kind: "upgrade",
        vers: "vers:gem/>=8.1.0|<8.2.0",
        note: "Rails 8.1 receives security fixes through 2027-10-10. Review the major-upgrade guide and Ruby minimum.",
      },
    ],
    deadline: "2026-08-09",
    sources: [
      {
        title: "Ruby on Rails maintenance policy",
        url: "https://rubyonrails.org/maintenance",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261023000000/https://rubyonrails.org/maintenance",
        archivedAt: "2026-10-23",
      },
      {
        title: "Rails releases and end-of-support announcement",
        url: "https://rubyonrails.org/2025/10/29/new-rails-releases-and-end-of-support-announcement",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261023000000/https://rubyonrails.org/2025/10/29/new-rails-releases-and-end-of-support-announcement",
        archivedAt: "2026-10-23",
      },
      {
        title: "Upgrading Ruby on Rails",
        url: "https://guides.rubyonrails.org/upgrading_ruby_on_rails.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261023000000/https://guides.rubyonrails.org/upgrading_ruby_on_rails.html",
        archivedAt: "2026-10-23",
      },
    ],
    provenance: {
      observedAt: "2026-10-23",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve application behavior and public interfaces while applying the official Rails 8.0 and 8.1 upgrade sections in order.",
        "Upgrade Ruby separately and first when necessary; Rails 8.0 and 8.1 require Ruby 3.2 or newer.",
        "Keep the Gemfile requirement and every Gemfile.lock on the same supported Rails release series.",
      ],
      steps: [
        {
          id: "update-rails-declaration",
          title: "Upgrade Rails 7.2 to Rails 8.0, then 8.1",
          instructions:
            "Set Rails to the latest 8.0 patch and run `bundle update rails`; after the application passes its checks, repeat for Rails 8.1.x.",
          targets: "declaration",
        },
        {
          id: "apply-rails-upgrade-guide",
          title: "Apply the Rails 8.0 and 8.1 upgrade sections",
          instructions:
            "Follow the official 7.2-to-8.0 and 8.0-to-8.1 sections, resolve each listed behavior change, and run the application tests between the two upgrades.",
          targets: "all",
        },
        {
          id: "update-framework-defaults",
          title: "Review the new framework defaults",
          instructions:
            "Run `bin/rails app:update`, review every generated change, enable the new framework defaults gradually, and update `config.load_defaults` only after the application is ready.",
          targets: "all",
        },
      ],
      verification: [
        { command: "bundle check", purpose: "Confirm the updated Rails dependency set is installed and consistent." },
        { command: "bin/rails test", purpose: "Run the Rails test suite after each upgrade step." },
        {
          command: "bin/rails runner 'puts Rails.version'",
          purpose: "Confirm the application boots on the intended Rails release.",
        },
      ],
    },
  },
  {
    id: "ruby.gem.rails-8.0.scheduled-end-of-life",
    ecosystem: "ruby",
    purl: "pkg:gem/rails",
    vers: "vers:gem/>=8.0.0|<8.1.0",
    event: "end-of-life",
    title: "Rails 8.0 security support ended",
    summary:
      "Rails 8.0 security support ended on 2026-11-07. The Rails 8.0.5.2 security release reaffirmed this cutoff.",
    severity: "high",
    replacement: "Rails 8.1.x",
    replacements: [
      {
        purl: "pkg:gem/rails",
        name: "Rails 8.1",
        kind: "upgrade",
        vers: "vers:gem/>=8.1.0|<8.2.0",
        note: "Rails 8.1 receives security fixes through 2027-10-10. Review the major-upgrade guide and Ruby minimum.",
      },
    ],
    deadline: "2026-11-07",
    sources: [
      {
        title: "Ruby on Rails maintenance policy",
        url: "https://rubyonrails.org/maintenance",
        accessedAt: "2026-12-03",
        archiveUrl: "https://web.archive.org/web/20261023000000/https://rubyonrails.org/maintenance",
        archivedAt: "2026-10-23",
      },
      {
        title: "Rails Versions 8.0.5.2 and 8.1.4.1 have been released!",
        url: "https://rubyonrails.org/2026/11/4/Rails-8.0.5.2-and-8.1.4.1-have-been-released",
        accessedAt: "2026-12-03",
      },
      {
        title: "Upgrading Ruby on Rails",
        url: "https://guides.rubyonrails.org/upgrading_ruby_on_rails.html",
        accessedAt: "2026-12-03",
        archiveUrl:
          "https://web.archive.org/web/20261023000000/https://guides.rubyonrails.org/upgrading_ruby_on_rails.html",
        archivedAt: "2026-10-23",
      },
    ],
    provenance: {
      observedAt: "2026-10-23",
      reviewedAt: "2026-12-03",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve application behavior and public interfaces while applying the official Rails 8.1 upgrade section.",
        "Keep the Gemfile requirement and every Gemfile.lock on the same Rails 8.1 release series.",
      ],
      steps: [
        {
          id: "update-rails-declaration",
          title: "Upgrade Rails to 8.1",
          instructions:
            "Set Rails to the latest 8.1 patch in the Gemfile and run `bundle update rails` to refresh every Gemfile.lock.",
          targets: "declaration",
        },
        {
          id: "apply-rails-upgrade-guide",
          title: "Apply the Rails 8.1 upgrade section",
          instructions:
            "Follow the official 8.0-to-8.1 section and resolve each listed behavior change before enabling the Rails 8.1 framework defaults.",
          targets: "all",
        },
        {
          id: "update-framework-defaults",
          title: "Review the Rails 8.1 defaults",
          instructions:
            "Run `bin/rails app:update`, review every generated change, enable the new framework defaults gradually, and update `config.load_defaults` only after the application is ready.",
          targets: "all",
        },
      ],
      verification: [
        { command: "bundle check", purpose: "Confirm the updated Rails dependency set is installed and consistent." },
        { command: "bin/rails test", purpose: "Run the Rails test suite after the upgrade." },
        { command: "bin/rails runner 'puts Rails.version'", purpose: "Confirm the application boots on Rails 8.1." },
      ],
    },
  },
  {
    id: "ruby.gem.rails-8.0.end-of-active-support",
    ecosystem: "ruby",
    purl: "pkg:gem/rails",
    vers: "vers:gem/>=8.0.0|<8.1.0",
    event: "end-of-active-support",
    title: "Rails 8.0 bug-fix support ended",
    summary: "Rails 8.0 bug-fix support ended on 2026-05-07 after a six-month extension.",
    severity: "medium",
    deadline: "2026-05-07",
    sources: [
      {
        title: "New Rails Releases and End of Support Announcement",
        url: "https://rubyonrails.org/2025/10/29/new-rails-releases-and-end-of-support-announcement",
        accessedAt: "2026-12-03",
      },
    ],
    provenance: { observedAt: "2026-12-03", reviewedAt: "2026-12-03", reviewer: "codex-agent", method: "manual" },
  },
  {
    id: "ruby.gem.rails-8.1.end-of-active-support",
    ecosystem: "ruby",
    purl: "pkg:gem/rails",
    vers: "vers:gem/>=8.1.0|<8.2.0",
    event: "end-of-active-support",
    title: "Rails 8.1 bug-fix support ended",
    summary: "Rails 8.1 bug-fix support ended on 2026-10-10.",
    severity: "medium",
    deadline: "2026-10-10",
    sources: [
      {
        title: "New Rails Releases and End of Support Announcement",
        url: "https://rubyonrails.org/2025/10/29/new-rails-releases-and-end-of-support-announcement",
        accessedAt: "2026-12-03",
      },
    ],
    provenance: { observedAt: "2026-12-03", reviewedAt: "2026-12-03", reviewer: "codex-agent", method: "manual" },
  },
  {
    id: "ruby.gem.rails-8.1.scheduled-end-of-life",
    ecosystem: "ruby",
    purl: "pkg:gem/rails",
    vers: "vers:gem/>=8.1.0|<8.2.0",
    event: "scheduled-end-of-life",
    title: "Rails 8.1 security support ends",
    summary: "Rails 8.1 security support ends on 2027-10-10.",
    severity: "low",
    deadline: "2027-10-10",
    sources: [
      {
        title: "New Rails Releases and End of Support Announcement",
        url: "https://rubyonrails.org/2025/10/29/new-rails-releases-and-end-of-support-announcement",
        accessedAt: "2026-12-03",
      },
    ],
    provenance: { observedAt: "2026-12-03", reviewedAt: "2026-12-03", reviewer: "codex-agent", method: "manual" },
  },
  {
    id: "ruby.gem.json.yanked-2.17.1.1",
    ecosystem: "ruby",
    purl: "pkg:gem/json",
    vers: "vers:gem/2.17.1.1",
    event: "removed",
    title: "json 2.17.1.1 is yanked",
    summary:
      "RubyGems lists json 2.17.1.1 as yanked: the version is not available for download or for other gems that depended on it. The version page also flags two known security vulnerabilities.",
    severity: "high",
    replacement: "A published json release that is not yanked",
    sources: [
      {
        title: "RubyGems: json 2.17.1.1 is yanked",
        url: "https://rubygems.org/gems/json/versions/2.17.1.1",
        accessedAt: "2026-10-18",
        archiveUrl: "https://web.archive.org/web/20261018000000/https://rubygems.org/gems/json/versions/2.17.1.1",
        archivedAt: "2026-10-18",
      },
    ],
    provenance: {
      observedAt: "2026-10-18",
      reviewedAt: "2026-10-18",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the Gemfile requirement, Gemfile.lock resolved version, and gemspec constraint on a published json release.",
        "Regenerate the lockfile after changing the requirement; do not keep a yanked version in the resolution.",
      ],
      steps: [
        {
          id: "replace-json-version",
          title: "Move off the yanked version",
          instructions:
            "Change the Gemfile or gemspec constraint to a published json release and run `bundle update json` so Gemfile.lock resolves a version that is not yanked.",
          targets: "declaration",
        },
        {
          id: "align-json-surfaces",
          title: "Align the lockfile and gemspec",
          instructions:
            "Check every Gemfile.lock in the repository and the gemspec constraint so none resolves the yanked version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "bundle exec ruby -e 'require \"json\"; puts JSON::VERSION'",
          purpose: "Confirm the resolved json version.",
        },
        { command: "bundle exec rake test", purpose: "Run the test suite with the replacement version." },
      ],
    },
    usage: [
      { kind: "import", language: "ruby", module: "json" },
      {
        kind: "call",
        language: "ruby",
        module: "json",
        targets: ["JSON.parse", "JSON.generate", "JSON.load", "JSON.dump", "JSON.pretty_generate"],
      },
    ],
  },
] as const;

export const data: RegistryV2 = {
  schemaVersion: "ebb.registry.v2",
  ecosystem: "ruby",
  freshness: { maxReviewAgeDays: 90 },
  rules: [...rules],
};

export default rules;
