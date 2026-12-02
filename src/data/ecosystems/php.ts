// Generated file - do not edit directly. Run npm run build:ecosystems.
import type { RegistryV2, RegistryV2Rule } from "../../registry.js";

export const ecosystem = "php" as const;

export const rules: readonly RegistryV2Rule[] = [
  {
    id: "php.runtime.end-of-active-support-8.2",
    ecosystem: "php",
    purl: "pkg:generic/php",
    vers: "vers:semver/>=8.2.0|<8.3.0",
    event: "end-of-active-support",
    title: "PHP 8.2 active support ended on 2024-12-31",
    summary:
      "The PHP supported versions table lists active support for PHP 8.2 until 2024-12-31. After that date the branch receives security fixes only until 2026-12-31.",
    severity: "low",
    replacement: "PHP 8.5 or later",
    replacements: [
      {
        purl: "pkg:generic/php",
        name: "PHP 8.5",
        kind: "upgrade",
        vers: "vers:semver/>=8.5.0|<8.6.0",
        note: "PHP 8.5 is in active support through 2027-12-31 and receives security fixes through 2029-12-31.",
      },
    ],
    deadline: "2024-12-31",
    sources: [
      { title: "PHP supported versions", url: "https://www.php.net/supported-versions.php", accessedAt: "2026-11-28" },
      { title: "PHP unsupported branches", url: "https://www.php.net/eol.php", accessedAt: "2026-11-28" },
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
        "Keep .php-version, .tool-versions, composer.json require.php and config.platform.php, composer.lock platform.php, CI matrices, and container images on one supported PHP release line.",
        "Confirm Composer packages and extensions build on the target PHP and reinstall dependencies after changing the runtime.",
      ],
      steps: [
        {
          id: "update-php-declaration",
          title: "Raise the PHP version",
          instructions:
            "Change the reported declaration from PHP 8.2 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-php-surfaces",
          title: "Align other PHP version surfaces",
          instructions:
            "Update CI setup-php versions, Dockerfile `php:` images, composer.json require.php and config.platform.php, and composer.lock platform.php so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "php --version", purpose: "Confirm the active runtime is the intended release." },
        {
          command: "composer validate && composer install",
          purpose: "Validate and reinstall dependencies on the new PHP.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite on the new PHP.",
        },
      ],
    },
  },
  {
    id: "php.runtime.eol-8.2",
    ecosystem: "php",
    purl: "pkg:generic/php",
    vers: "vers:semver/>=8.2.0|<8.3.0",
    event: "scheduled-end-of-life",
    title: "PHP 8.2 reaches end of security support on 2026-12-31",
    summary:
      "The PHP supported versions table schedules the end of security support for PHP 8.2 on 2026-12-31. After that date the branch is end-of-life and receives no further fixes from the PHP project.",
    severity: "low",
    replacement: "PHP 8.5 or later",
    replacements: [
      {
        purl: "pkg:generic/php",
        name: "PHP 8.5",
        kind: "upgrade",
        vers: "vers:semver/>=8.5.0|<8.6.0",
        note: "PHP 8.5 is in active support through 2027-12-31 and receives security fixes through 2029-12-31.",
      },
    ],
    deadline: "2026-12-31",
    sources: [
      { title: "PHP supported versions", url: "https://www.php.net/supported-versions.php", accessedAt: "2026-11-28" },
      { title: "PHP unsupported branches", url: "https://www.php.net/eol.php", accessedAt: "2026-11-28" },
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
        "Keep .php-version, .tool-versions, composer.json require.php and config.platform.php, composer.lock platform.php, CI matrices, and container images on one supported PHP release line.",
        "Confirm Composer packages and extensions build on the target PHP and reinstall dependencies after changing the runtime.",
      ],
      steps: [
        {
          id: "update-php-declaration",
          title: "Raise the PHP version",
          instructions:
            "Change the reported declaration from PHP 8.2 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-php-surfaces",
          title: "Align other PHP version surfaces",
          instructions:
            "Update CI setup-php versions, Dockerfile `php:` images, composer.json require.php and config.platform.php, and composer.lock platform.php so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "php --version", purpose: "Confirm the active runtime is the intended release." },
        {
          command: "composer validate && composer install",
          purpose: "Validate and reinstall dependencies on the new PHP.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite on the new PHP.",
        },
      ],
    },
  },
  {
    id: "php.runtime.end-of-active-support-8.3",
    ecosystem: "php",
    purl: "pkg:generic/php",
    vers: "vers:semver/>=8.3.0|<8.4.0",
    event: "end-of-active-support",
    title: "PHP 8.3 active support ended on 2025-12-31",
    summary:
      "The PHP supported versions table lists active support for PHP 8.3 until 2025-12-31. After that date the branch receives security fixes only until 2027-12-31.",
    severity: "low",
    replacement: "PHP 8.5 or later",
    replacements: [
      {
        purl: "pkg:generic/php",
        name: "PHP 8.5",
        kind: "upgrade",
        vers: "vers:semver/>=8.5.0|<8.6.0",
        note: "PHP 8.5 is in active support through 2027-12-31 and receives security fixes through 2029-12-31.",
      },
    ],
    deadline: "2025-12-31",
    sources: [
      { title: "PHP supported versions", url: "https://www.php.net/supported-versions.php", accessedAt: "2026-11-28" },
      { title: "PHP unsupported branches", url: "https://www.php.net/eol.php", accessedAt: "2026-11-28" },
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
        "Keep .php-version, .tool-versions, composer.json require.php and config.platform.php, composer.lock platform.php, CI matrices, and container images on one supported PHP release line.",
        "Confirm Composer packages and extensions build on the target PHP and reinstall dependencies after changing the runtime.",
      ],
      steps: [
        {
          id: "update-php-declaration",
          title: "Raise the PHP version",
          instructions:
            "Change the reported declaration from PHP 8.3 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-php-surfaces",
          title: "Align other PHP version surfaces",
          instructions:
            "Update CI setup-php versions, Dockerfile `php:` images, composer.json require.php and config.platform.php, and composer.lock platform.php so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "php --version", purpose: "Confirm the active runtime is the intended release." },
        {
          command: "composer validate && composer install",
          purpose: "Validate and reinstall dependencies on the new PHP.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite on the new PHP.",
        },
      ],
    },
  },
  {
    id: "php.runtime.eol-8.3",
    ecosystem: "php",
    purl: "pkg:generic/php",
    vers: "vers:semver/>=8.3.0|<8.4.0",
    event: "scheduled-end-of-life",
    title: "PHP 8.3 reaches end of security support on 2027-12-31",
    summary:
      "The PHP supported versions table schedules the end of security support for PHP 8.3 on 2027-12-31. After that date the branch is end-of-life and receives no further fixes from the PHP project.",
    severity: "low",
    replacement: "PHP 8.5 or later",
    replacements: [
      {
        purl: "pkg:generic/php",
        name: "PHP 8.5",
        kind: "upgrade",
        vers: "vers:semver/>=8.5.0|<8.6.0",
        note: "PHP 8.5 is in active support through 2027-12-31 and receives security fixes through 2029-12-31.",
      },
    ],
    deadline: "2027-12-31",
    sources: [
      { title: "PHP supported versions", url: "https://www.php.net/supported-versions.php", accessedAt: "2026-11-28" },
      { title: "PHP unsupported branches", url: "https://www.php.net/eol.php", accessedAt: "2026-11-28" },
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
        "Keep .php-version, .tool-versions, composer.json require.php and config.platform.php, composer.lock platform.php, CI matrices, and container images on one supported PHP release line.",
        "Confirm Composer packages and extensions build on the target PHP and reinstall dependencies after changing the runtime.",
      ],
      steps: [
        {
          id: "update-php-declaration",
          title: "Raise the PHP version",
          instructions:
            "Change the reported declaration from PHP 8.3 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-php-surfaces",
          title: "Align other PHP version surfaces",
          instructions:
            "Update CI setup-php versions, Dockerfile `php:` images, composer.json require.php and config.platform.php, and composer.lock platform.php so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "php --version", purpose: "Confirm the active runtime is the intended release." },
        {
          command: "composer validate && composer install",
          purpose: "Validate and reinstall dependencies on the new PHP.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite on the new PHP.",
        },
      ],
    },
  },
  {
    id: "php.runtime.end-of-active-support-8.4",
    ecosystem: "php",
    purl: "pkg:generic/php",
    vers: "vers:semver/>=8.4.0|<8.5.0",
    event: "end-of-active-support",
    title: "PHP 8.4 active support ends on 2026-12-31",
    summary:
      "The PHP supported versions table schedules the end of active support for PHP 8.4 on 2026-12-31. After that date the branch receives security fixes only until 2028-12-31.",
    severity: "low",
    replacement: "PHP 8.5 or later",
    replacements: [
      {
        purl: "pkg:generic/php",
        name: "PHP 8.5",
        kind: "upgrade",
        vers: "vers:semver/>=8.5.0|<8.6.0",
        note: "PHP 8.5 is in active support through 2027-12-31 and receives security fixes through 2029-12-31.",
      },
    ],
    deadline: "2026-12-31",
    sources: [
      { title: "PHP supported versions", url: "https://www.php.net/supported-versions.php", accessedAt: "2026-11-28" },
      { title: "PHP unsupported branches", url: "https://www.php.net/eol.php", accessedAt: "2026-11-28" },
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
        "Keep .php-version, .tool-versions, composer.json require.php and config.platform.php, composer.lock platform.php, CI matrices, and container images on one supported PHP release line.",
        "Confirm Composer packages and extensions build on the target PHP and reinstall dependencies after changing the runtime.",
      ],
      steps: [
        {
          id: "update-php-declaration",
          title: "Raise the PHP version",
          instructions:
            "Change the reported declaration from PHP 8.4 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-php-surfaces",
          title: "Align other PHP version surfaces",
          instructions:
            "Update CI setup-php versions, Dockerfile `php:` images, composer.json require.php and config.platform.php, and composer.lock platform.php so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "php --version", purpose: "Confirm the active runtime is the intended release." },
        {
          command: "composer validate && composer install",
          purpose: "Validate and reinstall dependencies on the new PHP.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite on the new PHP.",
        },
      ],
    },
  },
  {
    id: "php.runtime.eol-8.4",
    ecosystem: "php",
    purl: "pkg:generic/php",
    vers: "vers:semver/>=8.4.0|<8.5.0",
    event: "scheduled-end-of-life",
    title: "PHP 8.4 reaches end of security support on 2028-12-31",
    summary:
      "The PHP supported versions table schedules the end of security support for PHP 8.4 on 2028-12-31. After that date the branch is end-of-life and receives no further fixes from the PHP project.",
    severity: "low",
    replacement: "PHP 8.5 or later",
    replacements: [
      {
        purl: "pkg:generic/php",
        name: "PHP 8.5",
        kind: "upgrade",
        vers: "vers:semver/>=8.5.0|<8.6.0",
        note: "PHP 8.5 is in active support through 2027-12-31 and receives security fixes through 2029-12-31.",
      },
    ],
    deadline: "2028-12-31",
    sources: [
      { title: "PHP supported versions", url: "https://www.php.net/supported-versions.php", accessedAt: "2026-11-28" },
      { title: "PHP unsupported branches", url: "https://www.php.net/eol.php", accessedAt: "2026-11-28" },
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
        "Keep .php-version, .tool-versions, composer.json require.php and config.platform.php, composer.lock platform.php, CI matrices, and container images on one supported PHP release line.",
        "Confirm Composer packages and extensions build on the target PHP and reinstall dependencies after changing the runtime.",
      ],
      steps: [
        {
          id: "update-php-declaration",
          title: "Raise the PHP version",
          instructions:
            "Change the reported declaration from PHP 8.4 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-php-surfaces",
          title: "Align other PHP version surfaces",
          instructions:
            "Update CI setup-php versions, Dockerfile `php:` images, composer.json require.php and config.platform.php, and composer.lock platform.php so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "php --version", purpose: "Confirm the active runtime is the intended release." },
        {
          command: "composer validate && composer install",
          purpose: "Validate and reinstall dependencies on the new PHP.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite on the new PHP.",
        },
      ],
    },
  },
  {
    id: "php.runtime.end-of-active-support-8.5",
    ecosystem: "php",
    purl: "pkg:generic/php",
    vers: "vers:semver/>=8.5.0|<8.6.0",
    event: "end-of-active-support",
    title: "PHP 8.5 active support ends on 2027-12-31",
    summary:
      "The PHP supported versions table schedules the end of active support for PHP 8.5 on 2027-12-31. After that date the branch receives security fixes only until 2029-12-31.",
    severity: "low",
    replacement: "PHP 8.5 or later",
    replacements: [
      {
        purl: "pkg:generic/php",
        name: "PHP 8.6",
        kind: "upgrade",
        vers: "vers:semver/>=8.6.0|<8.7.0",
        note: "PHP 8.6 is in active support through 2028-12-31 and receives security fixes through 2030-12-31.",
      },
    ],
    deadline: "2027-12-31",
    sources: [
      { title: "PHP supported versions", url: "https://www.php.net/supported-versions.php", accessedAt: "2026-11-28" },
      { title: "PHP unsupported branches", url: "https://www.php.net/eol.php", accessedAt: "2026-11-28" },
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
        "Keep .php-version, .tool-versions, composer.json require.php and config.platform.php, composer.lock platform.php, CI matrices, and container images on one supported PHP release line.",
        "Confirm Composer packages and extensions build on the target PHP and reinstall dependencies after changing the runtime.",
      ],
      steps: [
        {
          id: "update-php-declaration",
          title: "Raise the PHP version",
          instructions:
            "Change the reported declaration from PHP 8.5 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-php-surfaces",
          title: "Align other PHP version surfaces",
          instructions:
            "Update CI setup-php versions, Dockerfile `php:` images, composer.json require.php and config.platform.php, and composer.lock platform.php so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "php --version", purpose: "Confirm the active runtime is the intended release." },
        {
          command: "composer validate && composer install",
          purpose: "Validate and reinstall dependencies on the new PHP.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite on the new PHP.",
        },
      ],
    },
  },
  {
    id: "php.runtime.eol-8.5",
    ecosystem: "php",
    purl: "pkg:generic/php",
    vers: "vers:semver/>=8.5.0|<8.6.0",
    event: "scheduled-end-of-life",
    title: "PHP 8.5 reaches end of security support on 2029-12-31",
    summary:
      "The PHP supported versions table schedules the end of security support for PHP 8.5 on 2029-12-31. After that date the branch is end-of-life and receives no further fixes from the PHP project.",
    severity: "low",
    replacement: "PHP 8.5 or later",
    replacements: [
      {
        purl: "pkg:generic/php",
        name: "PHP 8.6",
        kind: "upgrade",
        vers: "vers:semver/>=8.6.0|<8.7.0",
        note: "PHP 8.6 is in active support through 2028-12-31 and receives security fixes through 2030-12-31.",
      },
    ],
    deadline: "2029-12-31",
    sources: [
      { title: "PHP supported versions", url: "https://www.php.net/supported-versions.php", accessedAt: "2026-11-28" },
      { title: "PHP unsupported branches", url: "https://www.php.net/eol.php", accessedAt: "2026-11-28" },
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
        "Keep .php-version, .tool-versions, composer.json require.php and config.platform.php, composer.lock platform.php, CI matrices, and container images on one supported PHP release line.",
        "Confirm Composer packages and extensions build on the target PHP and reinstall dependencies after changing the runtime.",
      ],
      steps: [
        {
          id: "update-php-declaration",
          title: "Raise the PHP version",
          instructions:
            "Change the reported declaration from PHP 8.5 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-php-surfaces",
          title: "Align other PHP version surfaces",
          instructions:
            "Update CI setup-php versions, Dockerfile `php:` images, composer.json require.php and config.platform.php, and composer.lock platform.php so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "php --version", purpose: "Confirm the active runtime is the intended release." },
        {
          command: "composer validate && composer install",
          purpose: "Validate and reinstall dependencies on the new PHP.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite on the new PHP.",
        },
      ],
    },
  },
  {
    id: "php.runtime.eol-8.1",
    ecosystem: "php",
    purl: "pkg:generic/php",
    vers: "vers:semver/>=8.1.0|<8.2.0",
    event: "end-of-life",
    title: "PHP 8.1 is end-of-life",
    summary:
      "The PHP unsupported branches page lists the PHP 8.1 branch as end of life on 2025-12-31; the branch no longer receives security or bug fixes from the PHP project.",
    severity: "high",
    replacement: "PHP 8.3 or later",
    replacements: [
      {
        purl: "pkg:generic/php",
        name: "PHP 8.2",
        kind: "upgrade",
        vers: "vers:semver/>=8.2.0|<8.3.0",
        note: "PHP 8.2 receives security fixes only through 2026-12-31. Plan a further upgrade before that date.",
      },
    ],
    deadline: "2025-12-31",
    sources: [
      {
        title: "PHP unsupported branches",
        url: "https://www.php.net/eol.php",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261019000000/https://www.php.net/eol.php",
        archivedAt: "2026-10-19",
      },
      {
        title: "PHP supported versions",
        url: "https://www.php.net/supported-versions.php",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261019000000/https://www.php.net/supported-versions.php",
        archivedAt: "2026-10-19",
      },
    ],
    provenance: {
      observedAt: "2026-10-19",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep .php-version, .tool-versions, composer.json require.php and config.platform.php, composer.lock platform.php, CI matrices, and container images on one supported PHP release line.",
        "Confirm Composer packages and extensions build on the target PHP and reinstall dependencies after changing the runtime.",
      ],
      steps: [
        {
          id: "update-php-declaration",
          title: "Raise the PHP version",
          instructions:
            "Change the reported declaration from PHP 8.1 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-php-surfaces",
          title: "Align other PHP version surfaces",
          instructions:
            "Update CI setup-php versions, Dockerfile `php:` images, composer.json require.php and config.platform.php, and composer.lock platform.php so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "php --version", purpose: "Confirm the active runtime is the intended release." },
        {
          command: "composer validate && composer install",
          purpose: "Validate and reinstall dependencies on the new PHP.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite on the new PHP.",
        },
      ],
    },
  },
  {
    id: "php.runtime.eol-8.0",
    ecosystem: "php",
    purl: "pkg:generic/php",
    vers: "vers:semver/>=8.0.0|<8.1.0",
    event: "end-of-life",
    title: "PHP 8.0 is end-of-life",
    summary:
      "The PHP unsupported branches page lists the PHP 8.0 branch as end of life on 2023-11-26; the branch no longer receives security or bug fixes from the PHP project.",
    severity: "high",
    replacement: "PHP 8.3 or later",
    replacements: [
      {
        purl: "pkg:generic/php",
        name: "PHP 8.2",
        kind: "upgrade",
        vers: "vers:semver/>=8.2.0|<8.3.0",
        note: "PHP 8.2 receives security fixes only through 2026-12-31. Plan a further upgrade before that date.",
      },
    ],
    deadline: "2023-11-26",
    sources: [
      {
        title: "PHP unsupported branches",
        url: "https://www.php.net/eol.php",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261019000000/https://www.php.net/eol.php",
        archivedAt: "2026-10-19",
      },
      {
        title: "PHP supported versions",
        url: "https://www.php.net/supported-versions.php",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261019000000/https://www.php.net/supported-versions.php",
        archivedAt: "2026-10-19",
      },
    ],
    provenance: {
      observedAt: "2026-10-19",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep .php-version, .tool-versions, composer.json require.php and config.platform.php, composer.lock platform.php, CI matrices, and container images on one supported PHP release line.",
        "Confirm Composer packages and extensions build on the target PHP and reinstall dependencies after changing the runtime.",
      ],
      steps: [
        {
          id: "update-php-declaration",
          title: "Raise the PHP version",
          instructions:
            "Change the reported declaration from PHP 8.0 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-php-surfaces",
          title: "Align other PHP version surfaces",
          instructions:
            "Update CI setup-php versions, Dockerfile `php:` images, composer.json require.php and config.platform.php, and composer.lock platform.php so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "php --version", purpose: "Confirm the active runtime is the intended release." },
        {
          command: "composer validate && composer install",
          purpose: "Validate and reinstall dependencies on the new PHP.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite on the new PHP.",
        },
      ],
    },
  },
  {
    id: "php.runtime.eol-7.4",
    ecosystem: "php",
    purl: "pkg:generic/php",
    vers: "vers:semver/>=7.4.0|<8.0.0",
    event: "end-of-life",
    title: "PHP 7.4 is end-of-life",
    summary:
      "The PHP unsupported branches page lists the PHP 7.4 branch as end of life on 2022-11-28; the branch no longer receives security or bug fixes from the PHP project.",
    severity: "high",
    replacement: "PHP 8.3 or later",
    replacements: [
      {
        purl: "pkg:generic/php",
        name: "PHP 8.2",
        kind: "upgrade",
        vers: "vers:semver/>=8.2.0|<8.3.0",
        note: "PHP 8.2 receives security fixes only through 2026-12-31. Plan a further upgrade before that date.",
      },
    ],
    deadline: "2022-11-28",
    sources: [
      {
        title: "PHP unsupported branches",
        url: "https://www.php.net/eol.php",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261019000000/https://www.php.net/eol.php",
        archivedAt: "2026-10-19",
      },
      {
        title: "PHP supported versions",
        url: "https://www.php.net/supported-versions.php",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261019000000/https://www.php.net/supported-versions.php",
        archivedAt: "2026-10-19",
      },
    ],
    provenance: {
      observedAt: "2026-10-19",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep .php-version, .tool-versions, composer.json require.php and config.platform.php, composer.lock platform.php, CI matrices, and container images on one supported PHP release line.",
        "Confirm Composer packages and extensions build on the target PHP and reinstall dependencies after changing the runtime.",
      ],
      steps: [
        {
          id: "update-php-declaration",
          title: "Raise the PHP version",
          instructions:
            "Change the reported declaration from PHP 7.4 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-php-surfaces",
          title: "Align other PHP version surfaces",
          instructions:
            "Update CI setup-php versions, Dockerfile `php:` images, composer.json require.php and config.platform.php, and composer.lock platform.php so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "php --version", purpose: "Confirm the active runtime is the intended release." },
        {
          command: "composer validate && composer install",
          purpose: "Validate and reinstall dependencies on the new PHP.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite on the new PHP.",
        },
      ],
    },
  },
  {
    id: "php.runtime.eol-7.3",
    ecosystem: "php",
    purl: "pkg:generic/php",
    vers: "vers:semver/>=7.3.0|<7.4.0",
    event: "end-of-life",
    title: "PHP 7.3 is end-of-life",
    summary:
      "The PHP release branches list marks PHP 7.3 as end of life: active support ended on 2020-12-06 and security support ended on 2021-12-06.",
    severity: "high",
    replacement: "PHP 8.4 or later",
    replacements: [
      {
        purl: "pkg:generic/php",
        name: "PHP 8.2",
        kind: "upgrade",
        vers: "vers:semver/>=8.2.0|<8.3.0",
        note: "PHP 8.2 receives security fixes only through 2026-12-31. Plan a further upgrade before that date.",
      },
    ],
    deadline: "2021-12-06",
    sources: [
      {
        title: "PHP release branches",
        url: "https://www.php.net/releases/branches.php",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://www.php.net/releases/branches.php",
        archivedAt: "2026-10-20",
      },
      {
        title: "PHP supported versions",
        url: "https://www.php.net/supported-versions.php",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://www.php.net/supported-versions.php",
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
        "Keep .php-version, .tool-versions, composer.json require.php and config.platform.php, composer.lock platform.php, CI matrices, and container images on one supported PHP release line.",
        "Confirm Composer packages and extensions build on the target PHP and reinstall dependencies after changing the runtime.",
      ],
      steps: [
        {
          id: "update-php-declaration",
          title: "Raise the PHP version",
          instructions:
            "Change the reported declaration from PHP 7.3 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-php-surfaces",
          title: "Align other PHP version surfaces",
          instructions:
            "Update CI setup-php versions, Dockerfile `php:` images, composer.json require.php and config.platform.php, and composer.lock platform.php so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "php --version", purpose: "Confirm the active runtime is the intended release." },
        {
          command: "composer validate && composer install",
          purpose: "Validate and reinstall dependencies on the new PHP.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite on the new PHP.",
        },
      ],
    },
  },
  {
    id: "php.runtime.eol-7.2",
    ecosystem: "php",
    purl: "pkg:generic/php",
    vers: "vers:semver/>=7.2.0|<7.3.0",
    event: "end-of-life",
    title: "PHP 7.2 is end-of-life",
    summary:
      "The PHP release branches list marks PHP 7.2 as end of life: active support ended on 2019-11-30 and security support ended on 2020-11-30.",
    severity: "high",
    replacement: "PHP 8.4 or later",
    replacements: [
      {
        purl: "pkg:generic/php",
        name: "PHP 8.2",
        kind: "upgrade",
        vers: "vers:semver/>=8.2.0|<8.3.0",
        note: "PHP 8.2 receives security fixes only through 2026-12-31. Plan a further upgrade before that date.",
      },
    ],
    deadline: "2020-11-30",
    sources: [
      {
        title: "PHP release branches",
        url: "https://www.php.net/releases/branches.php",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://www.php.net/releases/branches.php",
        archivedAt: "2026-10-20",
      },
      {
        title: "PHP supported versions",
        url: "https://www.php.net/supported-versions.php",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://www.php.net/supported-versions.php",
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
        "Keep .php-version, .tool-versions, composer.json require.php and config.platform.php, composer.lock platform.php, CI matrices, and container images on one supported PHP release line.",
        "Confirm Composer packages and extensions build on the target PHP and reinstall dependencies after changing the runtime.",
      ],
      steps: [
        {
          id: "update-php-declaration",
          title: "Raise the PHP version",
          instructions:
            "Change the reported declaration from PHP 7.2 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-php-surfaces",
          title: "Align other PHP version surfaces",
          instructions:
            "Update CI setup-php versions, Dockerfile `php:` images, composer.json require.php and config.platform.php, and composer.lock platform.php so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "php --version", purpose: "Confirm the active runtime is the intended release." },
        {
          command: "composer validate && composer install",
          purpose: "Validate and reinstall dependencies on the new PHP.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite on the new PHP.",
        },
      ],
    },
  },
  {
    id: "php.runtime.eol-7.1",
    ecosystem: "php",
    purl: "pkg:generic/php",
    vers: "vers:semver/>=7.1.0|<7.2.0",
    event: "end-of-life",
    title: "PHP 7.1 is end-of-life",
    summary:
      "The PHP release branches list marks PHP 7.1 as end of life: active support ended on 2018-12-01 and security support ended on 2019-12-01.",
    severity: "high",
    replacement: "PHP 8.4 or later",
    replacements: [
      {
        purl: "pkg:generic/php",
        name: "PHP 8.2",
        kind: "upgrade",
        vers: "vers:semver/>=8.2.0|<8.3.0",
        note: "PHP 8.2 receives security fixes only through 2026-12-31. Plan a further upgrade before that date.",
      },
    ],
    deadline: "2019-12-01",
    sources: [
      {
        title: "PHP release branches",
        url: "https://www.php.net/releases/branches.php",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://www.php.net/releases/branches.php",
        archivedAt: "2026-10-20",
      },
      {
        title: "PHP supported versions",
        url: "https://www.php.net/supported-versions.php",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://www.php.net/supported-versions.php",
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
        "Keep .php-version, .tool-versions, composer.json require.php and config.platform.php, composer.lock platform.php, CI matrices, and container images on one supported PHP release line.",
        "Confirm Composer packages and extensions build on the target PHP and reinstall dependencies after changing the runtime.",
      ],
      steps: [
        {
          id: "update-php-declaration",
          title: "Raise the PHP version",
          instructions:
            "Change the reported declaration from PHP 7.1 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-php-surfaces",
          title: "Align other PHP version surfaces",
          instructions:
            "Update CI setup-php versions, Dockerfile `php:` images, composer.json require.php and config.platform.php, and composer.lock platform.php so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "php --version", purpose: "Confirm the active runtime is the intended release." },
        {
          command: "composer validate && composer install",
          purpose: "Validate and reinstall dependencies on the new PHP.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite on the new PHP.",
        },
      ],
    },
  },
  {
    id: "php.runtime.eol-7.0",
    ecosystem: "php",
    purl: "pkg:generic/php",
    vers: "vers:semver/>=7.0.0|<7.1.0",
    event: "end-of-life",
    title: "PHP 7.0 is end-of-life",
    summary:
      "The PHP release branches list marks PHP 7.0 as end of life: active support ended on 2018-01-04 and security support ended on 2019-01-10.",
    severity: "high",
    replacement: "PHP 8.4 or later",
    replacements: [
      {
        purl: "pkg:generic/php",
        name: "PHP 8.2",
        kind: "upgrade",
        vers: "vers:semver/>=8.2.0|<8.3.0",
        note: "PHP 8.2 receives security fixes only through 2026-12-31. Plan a further upgrade before that date.",
      },
    ],
    deadline: "2019-01-10",
    sources: [
      {
        title: "PHP release branches",
        url: "https://www.php.net/releases/branches.php",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://www.php.net/releases/branches.php",
        archivedAt: "2026-10-20",
      },
      {
        title: "PHP supported versions",
        url: "https://www.php.net/supported-versions.php",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://www.php.net/supported-versions.php",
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
        "Keep .php-version, .tool-versions, composer.json require.php and config.platform.php, composer.lock platform.php, CI matrices, and container images on one supported PHP release line.",
        "Confirm Composer packages and extensions build on the target PHP and reinstall dependencies after changing the runtime.",
      ],
      steps: [
        {
          id: "update-php-declaration",
          title: "Raise the PHP version",
          instructions:
            "Change the reported declaration from PHP 7.0 to a supported release (see the replacement), using the project's existing version manager.",
          targets: "declaration",
        },
        {
          id: "align-php-surfaces",
          title: "Align other PHP version surfaces",
          instructions:
            "Update CI setup-php versions, Dockerfile `php:` images, composer.json require.php and config.platform.php, and composer.lock platform.php so they agree.",
          targets: "all",
        },
      ],
      verification: [
        { command: "php --version", purpose: "Confirm the active runtime is the intended release." },
        {
          command: "composer validate && composer install",
          purpose: "Validate and reinstall dependencies on the new PHP.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite on the new PHP.",
        },
      ],
    },
  },
  {
    id: "php.package.laravel.framework-10.end-of-support",
    ecosystem: "php",
    purl: "pkg:composer/laravel/framework",
    vers: "vers:composer/>=10.0.0|<11.0.0",
    event: "end-of-support",
    title: "Laravel 10 is no longer supported",
    summary:
      "Laravel's support policy states that security fixes for Laravel 10 ended on 2025-02-04; the release no longer receives security or bug fixes from the Laravel project.",
    severity: "high",
    replacement: "Laravel 13",
    deadline: "2025-02-04",
    sources: [
      {
        title: "Laravel support policy",
        url: "https://laravel.com/docs/releases#support-policy",
        accessedAt: "2026-10-23",
        archiveUrl: "https://web.archive.org/web/20261023000000/https://laravel.com/docs/releases#support-policy",
        archivedAt: "2026-10-23",
      },
      {
        title: "Laravel 11 upgrade guide",
        url: "https://laravel.com/docs/11.x/upgrade",
        accessedAt: "2026-10-23",
        archiveUrl: "https://web.archive.org/web/20261023000000/https://laravel.com/docs/11.x/upgrade",
        archivedAt: "2026-10-23",
      },
      {
        title: "Laravel 12 upgrade guide",
        url: "https://laravel.com/docs/12.x/upgrade",
        accessedAt: "2026-10-23",
        archiveUrl: "https://web.archive.org/web/20261023000000/https://laravel.com/docs/12.x/upgrade",
        archivedAt: "2026-10-23",
      },
      {
        title: "Laravel 13 upgrade guide",
        url: "https://laravel.com/docs/13.x/upgrade",
        accessedAt: "2026-10-23",
        archiveUrl: "https://web.archive.org/web/20261023000000/https://laravel.com/docs/13.x/upgrade",
        archivedAt: "2026-10-23",
      },
    ],
    provenance: {
      observedAt: "2026-10-23",
      reviewedAt: "2026-10-23",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve routes, middleware, authentication, authorization, queues, scheduled jobs, database migrations, and externally visible application behavior while changing the Laravel major.",
        "Upgrade one major at a time and apply each official Laravel upgrade guide in order; do not skip a major when moving to Laravel 13.",
        "Confirm the target Laravel release supports the project's PHP version and align first-party Laravel packages before regenerating composer.lock.",
      ],
      steps: [
        {
          id: "raise-laravel-requirement",
          title: "Raise the Laravel requirement",
          instructions:
            "Change laravel/framework from 10.x one major at a time (11, 12, and 13) and update the related first-party package constraints named by each official upgrade guide.",
          targets: "declaration",
        },
        {
          id: "apply-laravel-upgrade-guides",
          title: "Apply each Laravel upgrade guide",
          instructions:
            "Work through the official upgrade guides for 11, 12, and 13, in order. Review every high-, medium-, and low-impact change that applies to the application and update configuration and code before continuing.",
          targets: "all",
        },
        {
          id: "regenerate-composer-lock",
          title: "Regenerate the Composer lockfile",
          instructions:
            "Run Composer with dependency updates enabled for laravel/framework and its related packages, review the resolved versions, and keep composer.json and composer.lock together.",
          targets: "declaration",
        },
      ],
      verification: [
        {
          command: "composer validate",
          purpose: "Validate composer.json and composer.lock after updating the framework and related packages.",
        },
        {
          command: "php artisan about",
          purpose: "Confirm the application boots and reports the intended Laravel and PHP versions.",
        },
        { command: "php artisan test", purpose: "Run the Laravel application test suite on the upgraded framework." },
      ],
    },
  },
  {
    id: "php.package.laravel.framework-11.end-of-support",
    ecosystem: "php",
    purl: "pkg:composer/laravel/framework",
    vers: "vers:composer/>=11.0.0|<12.0.0",
    event: "end-of-support",
    title: "Laravel 11 is no longer supported",
    summary:
      "Laravel's support policy states that security fixes for Laravel 11 ended on 2026-03-12; the release no longer receives security or bug fixes from the Laravel project.",
    severity: "high",
    replacement: "Laravel 13",
    deadline: "2026-03-12",
    sources: [
      {
        title: "Laravel support policy",
        url: "https://laravel.com/docs/releases#support-policy",
        accessedAt: "2026-10-23",
        archiveUrl: "https://web.archive.org/web/20261023000000/https://laravel.com/docs/releases#support-policy",
        archivedAt: "2026-10-23",
      },
      {
        title: "Laravel 12 upgrade guide",
        url: "https://laravel.com/docs/12.x/upgrade",
        accessedAt: "2026-10-23",
        archiveUrl: "https://web.archive.org/web/20261023000000/https://laravel.com/docs/12.x/upgrade",
        archivedAt: "2026-10-23",
      },
      {
        title: "Laravel 13 upgrade guide",
        url: "https://laravel.com/docs/13.x/upgrade",
        accessedAt: "2026-10-23",
        archiveUrl: "https://web.archive.org/web/20261023000000/https://laravel.com/docs/13.x/upgrade",
        archivedAt: "2026-10-23",
      },
    ],
    provenance: {
      observedAt: "2026-10-23",
      reviewedAt: "2026-10-23",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve routes, middleware, authentication, authorization, queues, scheduled jobs, database migrations, and externally visible application behavior while changing the Laravel major.",
        "Upgrade one major at a time and apply each official Laravel upgrade guide in order; do not skip a major when moving to Laravel 13.",
        "Confirm the target Laravel release supports the project's PHP version and align first-party Laravel packages before regenerating composer.lock.",
      ],
      steps: [
        {
          id: "raise-laravel-requirement",
          title: "Raise the Laravel requirement",
          instructions:
            "Change laravel/framework from 11.x one major at a time (12 and 13) and update the related first-party package constraints named by each official upgrade guide.",
          targets: "declaration",
        },
        {
          id: "apply-laravel-upgrade-guides",
          title: "Apply each Laravel upgrade guide",
          instructions:
            "Work through the official upgrade guides for 12 and 13, in order. Review every high-, medium-, and low-impact change that applies to the application and update configuration and code before continuing.",
          targets: "all",
        },
        {
          id: "regenerate-composer-lock",
          title: "Regenerate the Composer lockfile",
          instructions:
            "Run Composer with dependency updates enabled for laravel/framework and its related packages, review the resolved versions, and keep composer.json and composer.lock together.",
          targets: "declaration",
        },
      ],
      verification: [
        {
          command: "composer validate",
          purpose: "Validate composer.json and composer.lock after updating the framework and related packages.",
        },
        {
          command: "php artisan about",
          purpose: "Confirm the application boots and reports the intended Laravel and PHP versions.",
        },
        { command: "php artisan test", purpose: "Run the Laravel application test suite on the upgraded framework." },
      ],
    },
  },
  {
    id: "php.package.laravel.framework-12.end-of-active-support",
    ecosystem: "php",
    purl: "pkg:composer/laravel/framework",
    vers: "vers:composer/>=12.0.0|<13.0.0-0",
    event: "end-of-active-support",
    title: "Laravel 12 bug-fix support ended",
    summary: "Laravel 12 bug fixes ended on 2026-08-13. Security fixes continue through 2027-02-24.",
    severity: "medium",
    deadline: "2026-08-13",
    sources: [
      {
        title: "Laravel support policy",
        url: "https://laravel.com/docs/13.x/releases#support-policy",
        accessedAt: "2026-12-02",
      },
    ],
    provenance: { observedAt: "2026-12-02", reviewedAt: "2026-12-02", reviewer: "codex-agent", method: "manual" },
  },
  {
    id: "php.package.laravel.framework-12.end-of-support",
    ecosystem: "php",
    purl: "pkg:composer/laravel/framework",
    vers: "vers:composer/>=12.0.0|<13.0.0-0",
    event: "scheduled-end-of-life",
    title: "Laravel 12 security support ends",
    summary: "Laravel lists 2027-02-24 as the end of security fixes for Laravel 12.",
    severity: "low",
    deadline: "2027-02-24",
    sources: [
      {
        title: "Laravel support policy",
        url: "https://laravel.com/docs/13.x/releases#support-policy",
        accessedAt: "2026-12-02",
      },
    ],
    provenance: { observedAt: "2026-12-02", reviewedAt: "2026-12-02", reviewer: "codex-agent", method: "manual" },
  },
  {
    id: "php.package.laravel.framework-13.end-of-support",
    ecosystem: "php",
    purl: "pkg:composer/laravel/framework",
    vers: "vers:composer/>=13.0.0|<14.0.0-0",
    event: "scheduled-end-of-life",
    title: "Laravel 13 security support ends",
    summary: "Laravel lists 2028-03-17 as the end of security fixes for Laravel 13.",
    severity: "low",
    deadline: "2028-03-17",
    sources: [
      {
        title: "Laravel support policy",
        url: "https://laravel.com/docs/13.x/releases#support-policy",
        accessedAt: "2026-12-02",
      },
    ],
    provenance: { observedAt: "2026-12-02", reviewedAt: "2026-12-02", reviewer: "codex-agent", method: "manual" },
  },
  {
    id: "php.package.swiftmailer.swiftmailer.abandoned",
    ecosystem: "php",
    purl: "pkg:composer/swiftmailer/swiftmailer",
    vers: "vers:composer/*",
    event: "deprecated",
    title: "swiftmailer/swiftmailer is abandoned",
    summary:
      "Packagist marks swiftmailer/swiftmailer as abandoned and no longer maintained, and the author suggests using symfony/mailer instead. The Symfony project set Swiftmailer's end of maintenance for the end of November 2021.",
    severity: "high",
    replacement: "symfony/mailer",
    deadline: "2021-11-30",
    sources: [
      {
        title: "swiftmailer/swiftmailer on Packagist",
        url: "https://packagist.org/packages/swiftmailer/swiftmailer",
        accessedAt: "2026-10-19",
        archiveUrl: "https://web.archive.org/web/20261019000000/https://packagist.org/packages/swiftmailer/swiftmailer",
        archivedAt: "2026-10-19",
      },
      {
        title: "The end of Swiftmailer (Symfony Blog)",
        url: "https://symfony.com/blog/the-end-of-swiftmailer",
        accessedAt: "2026-10-19",
        archiveUrl: "https://web.archive.org/web/20261019000000/https://symfony.com/blog/the-end-of-swiftmailer",
        archivedAt: "2026-10-19",
      },
    ],
    provenance: {
      observedAt: "2026-10-19",
      reviewedAt: "2026-10-19",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve message construction, transport configuration, and delivery behavior while moving from Swiftmailer to Symfony Mailer.",
        "Keep composer.json, composer.lock, and any package that still requires swiftmailer/swiftmailer consistent after the replacement.",
      ],
      steps: [
        {
          id: "replace-swiftmailer-dependency",
          title: "Replace the dependency",
          instructions:
            "Remove swiftmailer/swiftmailer from composer.json and require symfony/mailer (and any transport packages the project needs), then run `composer update`.",
          targets: "declaration",
        },
        {
          id: "migrate-swiftmailer-usages",
          title: "Migrate Swiftmailer usages",
          instructions:
            "Replace reported Swift_Mailer and Swift_Message requires, use statements, constructors, and newInstance calls with the Symfony Mailer Email and Mailer APIs.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "composer validate && composer show symfony/mailer",
          purpose: "Confirm the Composer project is valid and symfony/mailer is installed.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite with the replacement mailer.",
        },
      ],
    },
    usage: [
      { kind: "import", language: "php", module: "Swift_Mailer" },
      { kind: "import", language: "php", module: "Swift_Message" },
      {
        kind: "call",
        language: "php",
        module: "Swift_Mailer",
        targets: ["new Swift_Mailer", "Swift_Mailer::newInstance"],
      },
      {
        kind: "call",
        language: "php",
        module: "Swift_Message",
        targets: ["new Swift_Message", "Swift_Message::newInstance"],
      },
    ],
  },
  {
    id: "php.package.zendframework.zend-stdlib.abandoned",
    ecosystem: "php",
    purl: "pkg:composer/zendframework/zend-stdlib",
    vers: "vers:composer/*",
    event: "deprecated",
    title: "zendframework/zend-stdlib is abandoned",
    summary:
      "Packagist marks zendframework/zend-stdlib as abandoned and no longer maintained, and the author suggests using laminas/laminas-stdlib instead. The Laminas Project announced that Zend Framework packages were archived and marked abandoned on Packagist when the project moved to Laminas.",
    severity: "high",
    replacement: "laminas/laminas-stdlib",
    deadline: "2019-12-31",
    sources: [
      {
        title: "zendframework/zend-stdlib on Packagist",
        url: "https://packagist.org/packages/zendframework/zend-stdlib",
        accessedAt: "2026-10-19",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://packagist.org/packages/zendframework/zend-stdlib",
        archivedAt: "2026-10-19",
      },
      {
        title: "Endings and Beginnings: Goodbye, and Please Welcome the Laminas Project!",
        url: "https://www.zendframework.com/blog/2020-01-24-laminas-launch.html",
        accessedAt: "2026-10-19",
        archiveUrl:
          "https://web.archive.org/web/20261019000000/https://www.zendframework.com/blog/2020-01-24-laminas-launch.html",
        archivedAt: "2026-10-19",
      },
    ],
    provenance: {
      observedAt: "2026-10-19",
      reviewedAt: "2026-10-19",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve array and parameter helper behavior while moving from Zend\\Stdlib to Laminas\\Stdlib.",
        "Keep composer.json, composer.lock, and any package that still requires zendframework/zend-stdlib consistent after the replacement.",
      ],
      steps: [
        {
          id: "replace-zend-stdlib-dependency",
          title: "Replace the dependency",
          instructions:
            "Remove zendframework/zend-stdlib from composer.json and require laminas/laminas-stdlib, then run `composer update`.",
          targets: "declaration",
        },
        {
          id: "migrate-zend-stdlib-usages",
          title: "Migrate Zend\\Stdlib usages",
          instructions:
            "Replace reported Zend\\Stdlib use statements, ArrayUtils calls, and Parameters constructors with the Laminas\\Stdlib equivalents.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "composer validate && composer show laminas/laminas-stdlib",
          purpose: "Confirm the Composer project is valid and laminas/laminas-stdlib is installed.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite with the replacement package.",
        },
      ],
    },
    usage: [
      { kind: "import", language: "php", module: "Zend\\Stdlib" },
      {
        kind: "call",
        language: "php",
        module: "Zend\\Stdlib",
        targets: ["Zend\\Stdlib\\ArrayUtils::merge", "new Zend\\Stdlib\\Parameters"],
      },
    ],
  },
  {
    id: "php.package.doctrine.cache.abandoned",
    ecosystem: "php",
    purl: "pkg:composer/doctrine/cache",
    vers: "vers:composer/*",
    event: "deprecated",
    title: "doctrine/cache is abandoned",
    summary: "Packagist marks doctrine/cache as abandoned and no longer maintained.",
    severity: "high",
    sources: [
      {
        title: "doctrine/cache on Packagist",
        url: "https://packagist.org/packages/doctrine/cache",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://packagist.org/packages/doctrine/cache",
        archivedAt: "2026-10-20",
      },
      {
        title: "doctrine/cache Composer metadata",
        url: "https://repo.packagist.org/p2/doctrine/cache.json",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://repo.packagist.org/p2/doctrine/cache.json",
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
        "Keep composer.json and composer.lock consistent after removing doctrine/cache, and check that no other package still requires it.",
        "Preserve existing behavior while replacing the abandoned package; review its public API usage before choosing a replacement.",
      ],
      steps: [
        {
          id: "replace-abandoned-package",
          title: "Replace the abandoned package",
          instructions:
            "Remove doctrine/cache from composer.json and replace it with a maintained alternative that fits how the project uses it, then run `composer update`.",
          targets: "declaration",
        },
      ],
      verification: [
        {
          command: "composer validate && composer install",
          purpose: "Confirm the Composer project is valid and installs without the abandoned package.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite after the replacement.",
        },
      ],
    },
  },
  {
    id: "php.package.fzaninotto.faker.abandoned",
    ecosystem: "php",
    purl: "pkg:composer/fzaninotto/faker",
    vers: "vers:composer/*",
    event: "deprecated",
    title: "fzaninotto/faker is abandoned",
    summary: "Packagist marks fzaninotto/faker as abandoned and no longer maintained.",
    severity: "high",
    sources: [
      {
        title: "fzaninotto/faker on Packagist",
        url: "https://packagist.org/packages/fzaninotto/faker",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://packagist.org/packages/fzaninotto/faker",
        archivedAt: "2026-10-20",
      },
      {
        title: "fzaninotto/faker Composer metadata",
        url: "https://repo.packagist.org/p2/fzaninotto/faker.json",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://repo.packagist.org/p2/fzaninotto/faker.json",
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
        "Keep composer.json and composer.lock consistent after removing fzaninotto/faker, and check that no other package still requires it.",
        "Preserve existing behavior while replacing the abandoned package; review its public API usage before choosing a replacement.",
      ],
      steps: [
        {
          id: "replace-abandoned-package",
          title: "Replace the abandoned package",
          instructions:
            "Remove fzaninotto/faker from composer.json and replace it with a maintained alternative that fits how the project uses it, then run `composer update`.",
          targets: "declaration",
        },
      ],
      verification: [
        {
          command: "composer validate && composer install",
          purpose: "Confirm the Composer project is valid and installs without the abandoned package.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite after the replacement.",
        },
      ],
    },
  },
  {
    id: "php.package.sensiolabs.security-checker.abandoned",
    ecosystem: "php",
    purl: "pkg:composer/sensiolabs/security-checker",
    vers: "vers:composer/*",
    event: "deprecated",
    title: "sensiolabs/security-checker is abandoned",
    summary:
      "Packagist marks sensiolabs/security-checker as abandoned and no longer maintained, and the author points to https://github.com/fabpot/local-php-security-checker.",
    severity: "high",
    replacement: "https://github.com/fabpot/local-php-security-checker",
    sources: [
      {
        title: "sensiolabs/security-checker on Packagist",
        url: "https://packagist.org/packages/sensiolabs/security-checker",
        accessedAt: "2026-10-20",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://packagist.org/packages/sensiolabs/security-checker",
        archivedAt: "2026-10-20",
      },
      {
        title: "sensiolabs/security-checker Composer metadata",
        url: "https://repo.packagist.org/p2/sensiolabs/security-checker.json",
        accessedAt: "2026-10-20",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://repo.packagist.org/p2/sensiolabs/security-checker.json",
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
        "Keep composer.json and composer.lock consistent after removing sensiolabs/security-checker, and check that no other package still requires it.",
        "Preserve existing behavior while replacing the abandoned package; review its public API usage before choosing a replacement.",
      ],
      steps: [
        {
          id: "replace-abandoned-package",
          title: "Replace the abandoned package",
          instructions:
            "Remove sensiolabs/security-checker from composer.json and adopt the tool the author points to (https://github.com/fabpot/local-php-security-checker), then run `composer update`.",
          targets: "declaration",
        },
      ],
      verification: [
        {
          command: "composer validate && composer install",
          purpose: "Confirm the Composer project is valid and installs without the abandoned package.",
        },
        {
          command: "composer validate && vendor/bin/phpunit",
          purpose: "Validate the Composer project and run the PHPUnit suite after the replacement.",
        },
      ],
    },
  },
] as const;

export const data: RegistryV2 = {
  schemaVersion: "ebb.registry.v2",
  ecosystem: "php",
  freshness: { maxReviewAgeDays: 90 },
  rules: [...rules],
};

export default rules;
