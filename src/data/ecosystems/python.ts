// Generated file - do not edit directly. Run npm run build:ecosystems.
import type { RegistryV2, RegistryV2Rule } from "../../registry.js";

export const ecosystem = "python" as const;

export const rules: readonly RegistryV2Rule[] = [
  {
    id: "python.runtime.eol-3.9-and-older",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/<3.10",
    event: "end-of-life",
    title: "Python 3.9 and older are end-of-life",
    summary: "These Python release lines no longer receive security or bug fixes from the Python core team.",
    severity: "high",
    replacement: "A supported Python release",
    replacements: [
      {
        purl: "pkg:generic/python",
        vers: "vers:pypi/>=3.11|<3.12",
        name: "Python 3.11",
        kind: "upgrade",
        note: "Scheduled maintenance ends in October 2027.",
      },
    ],
    deadline: "2025-10-31",
    "x-release-line-deadlines": {
      "2.6": "2013-10-29",
      "2.7": "2020-01-01",
      "3.0": "2009-06-27",
      "3.1": "2012-04-09",
      "3.2": "2016-02-20",
      "3.3": "2017-09-29",
      "3.4": "2019-03-18",
      "3.5": "2020-09-30",
      "3.6": "2021-12-23",
      "3.7": "2023-06-27",
      "3.8": "2024-10-07",
      "3.9": "2025-10-31",
    },
    sources: [
      {
        title: "Status of Python versions",
        url: "https://devguide.python.org/versions/",
        accessedAt: "2026-12-03",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://devguide.python.org/versions/",
        archivedAt: "2026-10-16",
      },
      {
        title: "PEP 596 — Python 3.9 release schedule",
        url: "https://peps.python.org/pep-0596/",
        accessedAt: "2026-12-03",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://peps.python.org/pep-0596/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-14",
      reviewedAt: "2026-12-03",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep project metadata, local version files, CI matrices, containers, and deployment runtimes on a mutually supported Python version.",
        "Confirm binary wheels and framework dependencies support the selected Python release.",
      ],
      steps: [
        {
          id: "update-python-declaration",
          title: "Update the Python requirement",
          instructions: "Raise the reported requires-python range or pinned runtime to a supported Python release.",
          targets: "declaration",
        },
        {
          id: "align-python-runtimes",
          title: "Align runtime surfaces",
          instructions: "Update matching version files, CI matrices, container images, and deployment configuration.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python --version", purpose: "Confirm the active Python runtime is supported." },
        { command: "python -m pytest", purpose: "Run the Python test suite on the target runtime." },
        { command: "python -m pip check", purpose: "Check installed dependency compatibility." },
      ],
    },
    "x-python": { kind: "runtime", maximumVersion: "3.9" },
  },
  {
    id: "python.package.nose.maintenance-only",
    ecosystem: "python",
    purl: "pkg:pypi/nose",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "nose is maintenance-only",
    summary:
      "The project warns that nose has been in maintenance mode for years and recommends alternatives for new projects.",
    severity: "high",
    replacement: "pytest, nose2, or unittest",
    sources: [
      {
        title: "nose note to users",
        url: "https://nose.readthedocs.io/en/latest/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://nose.readthedocs.io/en/latest/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-14",
      reviewedAt: "2026-10-14",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Choose one target test runner before editing tests and preserve discovery rules, fixtures, setup/teardown behavior, plugins, and command-line options.",
      ],
      steps: [
        {
          id: "choose-test-runner",
          title: "Choose the target runner",
          instructions: "Select pytest, nose2, or unittest based on the suite features and existing project tooling.",
          targets: "all",
        },
        {
          id: "migrate-nose-usages",
          title: "Migrate nose usages",
          instructions:
            "Replace reported imports, runner calls, test_suite configuration, and nose-specific assertions or plugins.",
          targets: "usages",
        },
        {
          id: "replace-nose-dependency",
          title: "Replace the dependency",
          instructions: "Remove nose from dependency declarations and add the selected runner and required plugins.",
          targets: "declaration",
        },
      ],
      verification: [
        { command: "python -m pytest", purpose: "Run the migrated test suite with pytest when selected." },
        { command: "python -m unittest discover", purpose: "Check standard-library test discovery when applicable." },
        { command: "python -m pip check", purpose: "Check installed dependency compatibility." },
      ],
    },
    usage: [
      { kind: "import", language: "python", module: "nose" },
      { kind: "call", language: "python", module: "nose", targets: ["run", "main"] },
      { kind: "config-key", language: "ini", key: "test_suite", valueIncludes: "nose.collector" },
    ],
    "x-python": { kind: "package", package: "nose" },
    replacements: [
      { purl: "pkg:pypi/pytest", name: "pytest", kind: "alternative" },
      { purl: "pkg:pypi/nose2", name: "nose2", kind: "alternative" },
    ],
  },
  {
    id: "python.package.django-nose.maintenance-only",
    ecosystem: "python",
    purl: "pkg:pypi/django-nose",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "django-nose is maintenance-only",
    summary:
      "The package states that it is in maintenance mode and recommends pytest or Django unittest for new projects.",
    severity: "high",
    replacement: "pytest-django or Django unittest",
    sources: [
      {
        title: "django-nose project notice",
        url: "https://pypi.org/project/django-nose/",
        accessedAt: "2026-11-07",
        archiveUrl: "https://web.archive.org/web/20261107000000/https://pypi.org/project/django-nose/",
        archivedAt: "2026-11-07",
      },
    ],
    provenance: {
      observedAt: "2026-11-07",
      reviewedAt: "2026-11-07",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve Django settings selection, database setup, fixture loading, test labels, and any django-nose plugin behavior.",
      ],
      steps: [
        {
          id: "choose-django-runner",
          title: "Choose the Django test runner",
          instructions: "Select pytest-django or Django's built-in test runner and document the chosen invocation.",
          targets: "all",
        },
        {
          id: "migrate-django-nose-configuration",
          title: "Migrate runner configuration",
          instructions:
            "Replace TEST_RUNNER, imports, plugins, and django-nose-specific options at every reported usage.",
          targets: "usages",
        },
        {
          id: "replace-django-nose-dependency",
          title: "Replace the dependency",
          instructions: "Remove django-nose and add only the target runner and plugins required by the suite.",
          targets: "declaration",
        },
      ],
      verification: [
        { command: "python manage.py test", purpose: "Run Django's configured test suite." },
        { command: "python -m pytest", purpose: "Run the suite through pytest-django when selected." },
        { command: "python -m pip check", purpose: "Check installed dependency compatibility." },
      ],
    },
    usage: [
      { kind: "import", language: "python", module: "django_nose" },
      { kind: "call", language: "python", module: "django_nose", targets: ["NoseTestSuiteRunner"] },
      { kind: "config-key", language: "python", key: "TEST_RUNNER", valueIncludes: "django_nose" },
    ],
    "x-python": { kind: "package", package: "django-nose" },
    replacements: [{ purl: "pkg:pypi/pytest-django", name: "pytest-django", kind: "alternative" }],
  },
  {
    id: "python.package.pycrypto.obsolete",
    ecosystem: "python",
    purl: "pkg:pypi/pycrypto",
    vers: "vers:pypi/*",
    event: "end-of-life",
    title: "PyCrypto is obsolete and vulnerable",
    summary:
      "The archived project warns that PyCrypto 2.x is unmaintained, obsolete, and contains security vulnerabilities.",
    severity: "critical",
    replacement: "pycryptodome or cryptography",
    deadline: "2022-01-27",
    sources: [
      {
        title: "Archived PyCrypto repository warning",
        url: "https://github.com/pycrypto/pycrypto",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://github.com/pycrypto/pycrypto",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-14",
      reviewedAt: "2026-10-14",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Treat this as a security-sensitive migration: preserve algorithms, modes, key sizes, padding, nonces or IVs, authentication tags, and serialized ciphertext formats.",
        "Do not silently change cryptographic primitives or defaults without explicit compatibility and security review.",
      ],
      steps: [
        {
          id: "choose-crypto-library",
          title: "Choose the maintained library",
          instructions:
            "Select pycryptodome for a closer Crypto namespace migration or cryptography for a higher-level maintained interface.",
          targets: "all",
        },
        {
          id: "replace-crypto-usages",
          title: "Migrate cryptographic usages",
          instructions:
            "Update every reported import and operation, making keys, modes, padding, nonces, tags, and encoding explicit.",
          targets: "usages",
        },
        {
          id: "replace-pycrypto-dependency",
          title: "Replace the dependency",
          instructions:
            "Remove pycrypto, add the selected maintained package, and regenerate the environment lock data.",
          targets: "declaration",
        },
        {
          id: "verify-test-vectors",
          title: "Verify cryptographic test vectors",
          instructions:
            "Confirm known plaintext/ciphertext vectors and backward compatibility with persisted encrypted data.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python -m pytest", purpose: "Run cryptographic vectors and repository tests." },
        { command: "python -m pip check", purpose: "Check installed dependency compatibility." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "Crypto" }],
    "x-python": { kind: "package", package: "pycrypto" },
    replacements: [
      { purl: "pkg:pypi/pycryptodome", name: "pycryptodome", kind: "alternative" },
      { purl: "pkg:pypi/cryptography", name: "cryptography", kind: "alternative" },
    ],
  },
  {
    id: "python.package.sklearn.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/sklearn",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "sklearn is deprecated on PyPI",
    summary:
      "The sklearn maintainers state that the PyPI package is deprecated and that scikit-learn is the actual distribution name.",
    severity: "high",
    replacement: "scikit-learn",
    sources: [
      {
        title: "sklearn deprecation notice",
        url: "https://pypi.org/project/sklearn/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/sklearn/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep Python imports as sklearn; only the distribution name used by installers and dependency metadata changes.",
      ],
      steps: [
        {
          id: "replace-sklearn-distribution",
          title: "Replace the distribution name",
          instructions:
            "Replace sklearn with scikit-learn in dependency declarations and installation commands without renaming sklearn imports.",
          targets: "declaration",
        },
        {
          id: "refresh-sklearn-environment",
          title: "Refresh the environment",
          instructions:
            "Regenerate lock data and confirm the intended scikit-learn version resolves for every supported Python runtime.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python -m pip check", purpose: "Check the resolved scikit-learn environment." },
        { command: "python -m pytest", purpose: "Run model, preprocessing, and repository tests." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "sklearn" }],
    "x-python": { kind: "package", package: "sklearn" },
    replacements: [{ purl: "pkg:pypi/scikit-learn", name: "scikit-learn", kind: "successor" }],
  },
  {
    id: "python.package.distribute.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/distribute",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "distribute is deprecated",
    summary:
      "The project describes Distribute as a deprecated Setuptools fork whose code was merged back into Setuptools.",
    severity: "high",
    replacement: "setuptools",
    sources: [
      {
        title: "Distribute deprecation notice",
        url: "https://pypi.org/project/distribute/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/distribute/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve build backend behavior, package metadata, entry points, and supported installer environments.",
      ],
      steps: [
        {
          id: "replace-distribute",
          title: "Replace Distribute",
          instructions:
            "Replace distribute requirements and bootstrap scripts with setuptools and remove distribute-specific installation logic.",
          targets: "all",
        },
        {
          id: "verify-package-build",
          title: "Verify package builds",
          instructions:
            "Build source and wheel distributions in a clean environment and inspect their metadata and entry points.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python -m pip check", purpose: "Check the packaging environment after replacement." },
        { command: "python -m pytest", purpose: "Run packaging and repository tests." },
      ],
    },
    "x-python": { kind: "package", package: "distribute" },
    replacements: [{ purl: "pkg:pypi/setuptools", name: "setuptools", kind: "successor" }],
  },
  {
    id: "python.package.pep8.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/pep8",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "pep8 was renamed to pycodestyle",
    summary: "The maintainers renamed the pep8 project to pycodestyle to reduce confusion.",
    severity: "medium",
    replacement: "pycodestyle",
    sources: [
      {
        title: "pycodestyle rename notice",
        url: "https://pypi.org/project/pycodestyle/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/pycodestyle/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve selected checks, ignore lists, file exclusions, maximum line length, and CI failure behavior.",
      ],
      steps: [
        {
          id: "replace-pep8",
          title: "Replace pep8 with pycodestyle",
          instructions:
            "Replace the dependency, commands, imports, and configuration section name with pycodestyle equivalents.",
          targets: "all",
        },
        {
          id: "compare-style-results",
          title: "Compare style results",
          instructions:
            "Run both configurations on the same source tree and review any changed diagnostics before removing pep8.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "python -m pycodestyle .",
          purpose: "Run the replacement style checker with project configuration.",
        },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "pep8" }],
    "x-python": { kind: "package", package: "pep8" },
    replacements: [{ purl: "pkg:pypi/pycodestyle", name: "pycodestyle", kind: "successor" }],
  },
  {
    id: "python.package.pyinj.archived",
    ecosystem: "python",
    purl: "pkg:pypi/pyinj",
    vers: "vers:pypi/*",
    event: "end-of-life",
    title: "pyinj is archived on PyPI",
    summary: "PyPI marks pyinj as archived, and the maintainers state that the repository is no longer maintained.",
    severity: "medium",
    replacement: "injx",
    sources: [
      {
        title: "pyinj archival and migration notice",
        url: "https://pypi.org/project/pyinj/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/pyinj/",
        archivedAt: "2026-10-16",
      },
      {
        title: "pyinj project status (PyPI Simple API)",
        url: "https://pypi.org/simple/pyinj/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/simple/pyinj/",
        archivedAt: "2026-10-16",
      },
      {
        title: "Project status markers (PEP 792)",
        url: "https://packaging.python.org/specifications/project-status-markers/",
        accessedAt: "2026-10-16",
        archiveUrl:
          "https://web.archive.org/web/20261016000000/https://packaging.python.org/specifications/project-status-markers/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve provider scopes, binding resolution, constructor injection, overrides, and application startup behavior.",
      ],
      steps: [
        {
          id: "replace-pyinj",
          title: "Replace pyinj with injx",
          instructions:
            "Replace the distribution and imports, then translate bindings and injection declarations to the injx API.",
          targets: "all",
        },
        {
          id: "verify-injection-graph",
          title: "Verify the injection graph",
          instructions:
            "Exercise application startup, nested dependencies, scopes, overrides, and missing-binding errors.",
          targets: "usages",
        },
      ],
      verification: [{ command: "python -m pytest", purpose: "Run dependency-injection and repository tests." }],
    },
    usage: [{ kind: "import", language: "python", module: "pyinj" }],
    "x-python": { kind: "package", package: "pyinj" },
    replacements: [{ purl: "pkg:pypi/injx", name: "injx", kind: "successor" }],
  },
  {
    id: "python.package.pytest-runner.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/pytest-runner",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "pytest-runner is deprecated",
    summary:
      "The maintainer warns that pytest-runner depends on deprecated Setuptools features and can bypass pip security mechanisms.",
    severity: "high",
    replacement: "tox, nox, or direct pytest invocation",
    replacements: [
      {
        purl: "pkg:pypi/tox",
        name: "tox",
        kind: "alternative",
        note: "The project recommends tox as a tool to bootstrap and run tests.",
      },
    ],
    sources: [
      {
        title: "pytest-runner deprecation notice",
        url: "https://pypi.org/project/pytest-runner/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/pytest-runner/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve test dependencies, pytest options, environment variables, supported Python versions, and CI exit behavior.",
      ],
      steps: [
        {
          id: "remove-pytest-runner",
          title: "Remove pytest-runner",
          instructions: "Remove pytest-runner from setup requirements and move test dependencies out of tests_require.",
          targets: "declaration",
        },
        {
          id: "add-test-bootstrap",
          title: "Add an explicit test runner",
          instructions:
            "Configure tox, nox, or the existing environment manager to install test dependencies and invoke pytest directly.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python -m pytest", purpose: "Run the test suite without setup.py test or pytest-runner." },
      ],
    },
    "x-python": { kind: "package", package: "pytest-runner" },
  },
  {
    id: "python.package.ipaddr.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/ipaddr",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "ipaddr is superseded",
    summary:
      "The project states that ipaddr was superseded by the Python standard-library ipaddress module and its Python 2 backport.",
    severity: "medium",
    replacement: "ipaddress",
    sources: [
      {
        title: "ipaddr supersession notice",
        url: "https://pypi.org/project/ipaddr/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/ipaddr/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve IPv4 and IPv6 parsing, strictness, network boundaries, address ordering, exception behavior, and text formatting.",
      ],
      steps: [
        {
          id: "replace-ipaddr",
          title: "Replace ipaddr",
          instructions:
            "Replace the dependency and translate IPAddress, IPNetwork, and related usages to the standard-library ipaddress API.",
          targets: "all",
        },
        {
          id: "verify-address-edge-cases",
          title: "Verify address behavior",
          instructions:
            "Test IPv4, IPv6, malformed input, host bits, networks, containment, and serialization used by the application.",
          targets: "usages",
        },
      ],
      verification: [{ command: "python -m pytest", purpose: "Run networking edge cases and repository tests." }],
    },
    usage: [{ kind: "import", language: "python", module: "ipaddr" }],
    "x-python": { kind: "package", package: "ipaddr" },
    replacements: [{ purl: "pkg:pypi/ipaddress", name: "ipaddress", kind: "successor" }],
  },
  {
    id: "python.package.django-celery.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/django-celery",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "django-celery is no longer required",
    summary: "The project states that django-celery is no longer required because Celery supports Django directly.",
    severity: "high",
    replacement: "Celery's built-in Django integration",
    replacements: [
      {
        purl: "pkg:pypi/celery",
        name: "celery",
        kind: "successor",
        note: "Use the Django integration built into Celery and follow its Django setup guide.",
      },
    ],
    sources: [
      {
        title: "django-celery retirement notice",
        url: "https://pypi.org/project/django-celery/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/django-celery/",
        archivedAt: "2026-10-16",
      },
      {
        title: "Celery Django integration",
        url: "https://docs.celeryq.dev/en/stable/django/first-steps-with-django.html",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve task discovery, broker and result settings, periodic schedules, worker startup, retries, and Django application initialization.",
      ],
      steps: [
        {
          id: "adopt-celery-django",
          title: "Adopt Celery's Django integration",
          instructions:
            "Configure the Celery application using the current Django integration and translate djcelery settings and setup calls.",
          targets: "all",
        },
        {
          id: "remove-django-celery",
          title: "Remove django-celery",
          instructions:
            "Remove django-celery and djcelery from dependencies, installed applications, imports, commands, and migrations after data needs are resolved.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python -m pytest", purpose: "Run task, scheduling, result-backend, and repository tests." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "djcelery" }],
    "x-python": { kind: "package", package: "django-celery" },
  },
  {
    id: "python.package.datacommons.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/datacommons",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "datacommons is deprecated",
    summary:
      "The maintainers state that datacommons is no longer maintained or functional and direct users to datacommons-client.",
    severity: "high",
    replacement: "datacommons-client",
    sources: [
      {
        title: "datacommons deprecation notice",
        url: "https://pypi.org/project/datacommons/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/datacommons/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve API endpoints, authentication, statistical-variable identifiers, entity queries, response shapes, pagination, and retry behavior.",
      ],
      steps: [
        {
          id: "replace-datacommons",
          title: "Replace the Data Commons client",
          instructions:
            "Replace datacommons with datacommons-client and translate client construction and API calls using the official migration guide.",
          targets: "all",
        },
        {
          id: "verify-datacommons-results",
          title: "Verify query results",
          instructions:
            "Compare representative entity, observation, and graph query responses and error paths against expected fixtures.",
          targets: "usages",
        },
      ],
      verification: [{ command: "python -m pytest", purpose: "Run Data Commons integration and repository tests." }],
    },
    usage: [{ kind: "import", language: "python", module: "datacommons" }],
    "x-python": { kind: "package", package: "datacommons" },
    replacements: [{ purl: "pkg:pypi/datacommons-client", name: "datacommons-client", kind: "successor" }],
  },
  {
    id: "python.package.vsdeband.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/vsdeband",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "vsdeband is deprecated",
    summary: "The maintainer marks vsdeband as deprecated and directs users to the vsjetpack package.",
    severity: "medium",
    replacement: "vsjetpack",
    sources: [
      {
        title: "vsdeband deprecation notice",
        url: "https://pypi.org/project/vsdeband/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/vsdeband/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve filter selection, thresholds, planes, grain behavior, frame formats, and rendered video output.",
      ],
      steps: [
        {
          id: "replace-vsdeband",
          title: "Replace vsdeband",
          instructions:
            "Replace the dependency and translate vsdeband imports and filter calls to their vsjetpack equivalents.",
          targets: "all",
        },
        {
          id: "compare-video-output",
          title: "Compare rendered output",
          instructions:
            "Render representative clips and compare frame properties and visual output around gradients and motion.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python -m pytest", purpose: "Run video-processing and repository tests when defined." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "vsdeband" }],
    "x-python": { kind: "package", package: "vsdeband" },
    replacements: [{ purl: "pkg:pypi/vsjetpack", name: "vsjetpack", kind: "successor" }],
  },
  {
    id: "python.package.multimodal-timesfm.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/multimodal-timesfm",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "multimodal-timesfm is no longer maintained",
    summary: "The maintainer states that multimodal-timesfm was renamed and is no longer maintained under that name.",
    severity: "medium",
    replacement: "tsfmx",
    sources: [
      {
        title: "multimodal-timesfm rename notice",
        url: "https://pypi.org/project/multimodal-timesfm/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/multimodal-timesfm/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve model identifiers, checkpoints, preprocessing, forecast horizons, covariates, device selection, and output shapes.",
      ],
      steps: [
        {
          id: "replace-multimodal-timesfm",
          title: "Replace multimodal-timesfm",
          instructions: "Replace the distribution and translate imports, model loading, and forecast calls to tsfmx.",
          targets: "all",
        },
        {
          id: "compare-forecasts",
          title: "Compare forecast behavior",
          instructions:
            "Run pinned fixtures through both packages and compare shapes, missing-value handling, and forecast tolerances.",
          targets: "usages",
        },
      ],
      verification: [{ command: "python -m pytest", purpose: "Run forecasting and repository tests when defined." }],
    },
    usage: [{ kind: "import", language: "python", module: "multimodal_timesfm" }],
    "x-python": { kind: "package", package: "multimodal-timesfm" },
    replacements: [{ purl: "pkg:pypi/tsfmx", name: "tsfmx", kind: "successor" }],
  },
  {
    id: "python.package.saroku.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/saroku",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "saroku was renamed to trikesh",
    summary: "The maintainer states that saroku was renamed and is no longer maintained under that name.",
    severity: "medium",
    replacement: "trikesh",
    sources: [
      {
        title: "saroku rename notice",
        url: "https://pypi.org/project/saroku/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/saroku/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: ["Preserve command behavior, configuration, output formats, and any persisted state."],
      steps: [
        {
          id: "replace-saroku",
          title: "Replace saroku",
          instructions: "Replace the distribution and translate saroku imports and commands to trikesh equivalents.",
          targets: "all",
        },
      ],
      verification: [{ command: "python -m pytest", purpose: "Run affected command and repository tests." }],
    },
    usage: [{ kind: "import", language: "python", module: "saroku" }],
    "x-python": { kind: "package", package: "saroku" },
    replacements: [{ purl: "pkg:pypi/trikesh", name: "trikesh", kind: "successor" }],
  },
  {
    id: "python.package.seofleet-cli.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/seofleet-cli",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "seofleet-cli is deprecated",
    summary:
      "The maintainer renamed seofleet-cli to llmscout-cli and states that no further releases will be published under the old name.",
    severity: "medium",
    replacement: "llmscout-cli",
    sources: [
      {
        title: "seofleet-cli deprecation notice",
        url: "https://pypi.org/project/seofleet-cli/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/seofleet-cli/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: ["Preserve scan targets, configured checks, output formats, exit codes, and CI invocation."],
      steps: [
        {
          id: "replace-seofleet-cli",
          title: "Replace seofleet-cli",
          instructions:
            "Replace the distribution and CLI invocation with llmscout-cli, then migrate configuration using the current project documentation.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python -m pytest", purpose: "Run CLI integration and repository tests when defined." },
      ],
    },
    "x-python": { kind: "package", package: "seofleet-cli" },
    replacements: [{ purl: "pkg:pypi/llmscout-cli", name: "llmscout-cli", kind: "successor" }],
  },
  {
    id: "python.package.superlinked-server.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/superlinked-server",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "superlinked-server is deprecated",
    summary:
      "The maintainer identifies superlinked-server as a legacy package deprecated for new projects and directs users to SIE Server and sie-sdk.",
    severity: "medium",
    replacement: "SIE Server and sie-sdk",
    replacements: [
      {
        purl: "pkg:pypi/sie-sdk",
        name: "sie-sdk",
        kind: "successor",
        note: "The maintainer recommends SIE for new work. Run a SIE server and follow its SDK migration guidance.",
      },
    ],
    requires: { python: "3.12" },
    sources: [
      {
        title: "superlinked-server deprecation notice",
        url: "https://pypi.org/project/superlinked-server/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/superlinked-server/",
        archivedAt: "2026-10-16",
      },
      { title: "SIE SDK package metadata", url: "https://pypi.org/project/sie-sdk/", accessedAt: "2026-11-28" },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve model selection, indexing, query behavior, deployment settings, authentication, and response contracts.",
      ],
      steps: [
        {
          id: "replace-superlinked-server",
          title: "Adopt SIE",
          instructions:
            "Deploy SIE Server, replace the legacy package with sie-sdk, and translate server and client configuration to the current interfaces.",
          targets: "all",
        },
      ],
      verification: [{ command: "python -m pytest", purpose: "Run inference, indexing, query, and repository tests." }],
    },
    usage: [{ kind: "import", language: "python", module: "superlinked_server" }],
    "x-python": { kind: "package", package: "superlinked-server" },
  },
  {
    id: "python.package.goobook.eol",
    ecosystem: "python",
    purl: "pkg:pypi/goobook",
    vers: "vers:pypi/*",
    event: "end-of-life",
    title: "goobook is no longer maintained",
    summary: "The maintainer states that the project is no longer maintained.",
    severity: "medium",
    sources: [
      {
        title: "goobook maintenance notice",
        url: "https://pypi.org/project/goobook/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/goobook/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve contact fields, address-book search, authentication, caching, and command output used by scripts.",
      ],
      steps: [
        {
          id: "replace-goobook",
          title: "Select a maintained contacts client",
          instructions:
            "Choose a maintained Google Contacts or CardDAV client, export or preserve local state, and replace goobook commands and integrations.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "python -m pytest",
          purpose: "Run contact lookup, synchronization, and repository tests when defined.",
        },
      ],
    },
    "x-python": { kind: "package", package: "goobook" },
  },
  {
    id: "python.package.imagej.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/imagej",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "imagej was renamed to pyimagej",
    summary: "The maintainers state that the imagej Python package was renamed to pyimagej.",
    severity: "medium",
    replacement: "pyimagej",
    sources: [
      {
        title: "imagej rename notice",
        url: "https://pypi.org/project/imagej/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/imagej/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve ImageJ initialization, JVM options, endpoints, datasets, conversions, and headless behavior.",
      ],
      steps: [
        {
          id: "replace-imagej",
          title: "Replace imagej with pyimagej",
          instructions:
            "Replace the distribution and verify imports and initialization against the current pyimagej API.",
          targets: "all",
        },
      ],
      verification: [{ command: "python -m pytest", purpose: "Run ImageJ integration and repository tests." }],
    },
    usage: [{ kind: "import", language: "python", module: "imagej" }],
    "x-python": { kind: "package", package: "imagej" },
    replacements: [{ purl: "pkg:pypi/pyimagej", name: "pyimagej", kind: "successor" }],
  },
  {
    id: "python.package.poetry-version-plugin.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/poetry-version-plugin",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "poetry-version-plugin is deprecated",
    summary:
      "The maintainer states that poetry-version-plugin is deprecated and recommends migrating to other project and versioning tools.",
    severity: "medium",
    replacement: "uv, PDM, Hatch, or poetry-dynamic-versioning",
    replacements: [
      {
        purl: "pkg:pypi/hatch",
        name: "hatch",
        kind: "alternative",
        note: "The maintainer lists Hatch as an alternative with built-in versioning.",
      },
      {
        purl: "pkg:pypi/pdm",
        name: "pdm",
        kind: "alternative",
        note: "The maintainer lists PDM as an alternative with built-in versioning.",
      },
    ],
    sources: [
      {
        title: "poetry-version-plugin deprecation notice",
        url: "https://pypi.org/project/poetry-version-plugin/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/poetry-version-plugin/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve the version source, tag format, source-tree state, built metadata, editable installs, and release automation.",
      ],
      steps: [
        {
          id: "replace-poetry-version-plugin",
          title: "Replace dynamic versioning",
          instructions:
            "Choose a maintained versioning workflow, migrate Poetry configuration and release jobs, and remove poetry-version-plugin.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python -m build", purpose: "Build distributions and inspect their resolved versions." },
      ],
    },
    "x-python": { kind: "package", package: "poetry-version-plugin" },
  },
  {
    id: "python.package.api-shield.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/api-shield",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "api-shield is deprecated",
    summary:
      "The maintainer renamed api-shield to waygate and states that no further releases will be published under the old name.",
    severity: "medium",
    replacement: "waygate",
    sources: [
      {
        title: "api-shield deprecation notice",
        url: "https://pypi.org/project/api-shield/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/api-shield/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve feature flags, rollout state, rate limits, maintenance windows, storage, and framework adapters.",
      ],
      steps: [
        {
          id: "replace-api-shield",
          title: "Replace api-shield",
          instructions:
            "Replace the distribution, change shield imports and commands to waygate, and migrate configuration using the maintained documentation.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python -m pytest", purpose: "Run policy, rollout, rate-limit, and repository tests." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "shield" }],
    "x-python": { kind: "package", package: "api-shield" },
    replacements: [{ purl: "pkg:pypi/waygate", name: "waygate", kind: "successor" }],
  },
  {
    id: "python.package.asyncio-requests.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/asyncio-requests",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "asyncio-requests is retired",
    summary:
      "The maintainer states that asyncio-requests is retired and that development continues under the asyncio-gateway name.",
    severity: "high",
    replacement: "asyncio-gateway",
    sources: [
      {
        title: "asyncio-gateway migration notice",
        url: "https://pypi.org/project/asyncio-gateway/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/asyncio-gateway/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve HTTP, SOAP, FTP, and SFTP behavior, TLS verification, retries, processors, response envelopes, and error handling.",
      ],
      steps: [
        {
          id: "replace-asyncio-requests",
          title: "Replace asyncio-requests",
          instructions:
            "Replace the distribution and asyncio_requests imports with asyncio-gateway interfaces, then review the documented breaking and security changes.",
          targets: "all",
        },
      ],
      verification: [{ command: "python -m pytest", purpose: "Run protocol, TLS, response, and repository tests." }],
    },
    usage: [{ kind: "import", language: "python", module: "asyncio_requests" }],
    "x-python": { kind: "package", package: "asyncio-requests" },
    replacements: [{ purl: "pkg:pypi/asyncio-gateway", name: "asyncio-gateway", kind: "successor" }],
  },
  {
    id: "python.package.opennms-api-wrapper.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/opennms-api-wrapper",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "opennms-api-wrapper was renamed",
    summary:
      "The maintainer renamed opennms-api-wrapper to python-opennms and states that no further releases will be published under the old name.",
    severity: "medium",
    replacement: "python-opennms",
    sources: [
      {
        title: "opennms-api-wrapper rename notice",
        url: "https://pypi.org/project/opennms-api-wrapper/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/opennms-api-wrapper/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve server URLs, authentication, timeout and TLS settings, resource queries, pagination, and response models.",
      ],
      steps: [
        {
          id: "replace-opennms-api-wrapper",
          title: "Replace the OpenNMS client",
          instructions:
            "Replace the distribution and migrate opennms_api_wrapper imports to the opennms module provided by python-opennms.",
          targets: "all",
        },
      ],
      verification: [{ command: "python -m pytest", purpose: "Run OpenNMS client and repository tests." }],
    },
    usage: [{ kind: "import", language: "python", module: "opennms_api_wrapper" }],
    "x-python": { kind: "package", package: "opennms-api-wrapper" },
    replacements: [{ purl: "pkg:pypi/python-opennms", name: "python-opennms", kind: "successor" }],
  },
  {
    id: "python.package.apisec-code-bolt.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/apisec-code-bolt",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "apisec-code-bolt was renamed",
    summary:
      "The maintainer states that apisec-code-bolt was renamed to apisec-surface and receives no further releases under the old name.",
    severity: "medium",
    replacement: "apisec-surface",
    sources: [
      {
        title: "apisec-surface rename notice",
        url: "https://pypi.org/project/apisec-surface/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/apisec-surface/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve authentication, configuration, saved credentials, scan scope, manifest output, upload behavior, and CI exit codes.",
      ],
      steps: [
        {
          id: "replace-apisec-code-bolt",
          title: "Replace apisec-code-bolt",
          instructions:
            "Replace the distribution with apisec-surface and verify the renamed command, while retaining compatible state and configuration documented by the maintainer.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python -m pytest", purpose: "Run APIsec CLI integration and repository tests when defined." },
      ],
    },
    "x-python": { kind: "package", package: "apisec-code-bolt" },
    replacements: [{ purl: "pkg:pypi/apisec-surface", name: "apisec-surface", kind: "successor" }],
  },
  {
    id: "python.package.ghops.eol",
    ecosystem: "python",
    purl: "pkg:pypi/ghops",
    vers: "vers:pypi/*",
    event: "end-of-life",
    title: "ghops is deprecated and no longer maintained",
    summary: "The maintainer states that ghops is deprecated and no longer maintained, and directs users to repoindex.",
    severity: "high",
    replacement: "repoindex",
    sources: [
      {
        title: "ghops deprecation notice",
        url: "https://pypi.org/project/ghops/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/ghops/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve repository discovery, grouping, metadata, configuration, command output, and any persisted collection state.",
      ],
      steps: [
        {
          id: "replace-ghops",
          title: "Move to repoindex",
          instructions:
            "Replace ghops with repoindex, translate configuration and commands, and migrate any persisted repository collection data.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "python -m pytest",
          purpose: "Run repository discovery, metadata, command, and project tests when defined.",
        },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "ghops" }],
    "x-python": { kind: "package", package: "ghops" },
    replacements: [{ purl: "pkg:pypi/repoindex", name: "repoindex", kind: "successor" }],
  },
  {
    id: "python.package.mondobrain.eol",
    ecosystem: "python",
    purl: "pkg:pypi/mondobrain",
    vers: "vers:pypi/*",
    event: "end-of-life",
    title: "mondobrain is no longer maintained",
    summary:
      "The maintainer yanked mondobrain releases because the project is no longer maintained and recommends datawhys.",
    severity: "high",
    replacement: "datawhys",
    sources: [
      {
        title: "mondobrain maintenance and replacement notice",
        url: "https://pypi.org/project/mondobrain/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/mondobrain/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve data loading, analysis workflows, notebook integration, model behavior, and serialized artifacts relied on by users.",
      ],
      steps: [
        {
          id: "replace-mondobrain",
          title: "Move to datawhys",
          instructions:
            "Replace the distribution and translate mondobrain imports and workflows to datawhys equivalents.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python -m pytest", purpose: "Run affected data workflow and project tests when defined." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "mondobrain" }],
    "x-python": { kind: "package", package: "mondobrain" },
    replacements: [{ purl: "pkg:pypi/datawhys", name: "datawhys", kind: "successor" }],
  },
  {
    id: "python.package.vsscale.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/vsscale",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "vsscale is deprecated",
    summary: "The maintainer states that vsscale is deprecated and directs users to vsjetpack.",
    severity: "medium",
    replacement: "vsjetpack",
    sources: [
      {
        title: "vsscale deprecation notice",
        url: "https://pypi.org/project/vsscale/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/vsscale/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve scaling kernels, descaling behavior, clip formats, dimensions, chroma handling, and VapourSynth frame output.",
      ],
      steps: [
        {
          id: "replace-vsscale",
          title: "Move to vsjetpack",
          instructions:
            "Replace vsscale with vsjetpack and translate scaling and descaling imports and calls to the maintained APIs.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "python -m pytest",
          purpose: "Run VapourSynth scaling, format, dimension, and project tests when defined.",
        },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "vsscale" }],
    "x-python": { kind: "package", package: "vsscale" },
    replacements: [{ purl: "pkg:pypi/vsjetpack", name: "vsjetpack", kind: "successor" }],
  },
  {
    id: "python.package.batchnotebook.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/batchnotebook",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "BatchNotebook is deprecated",
    summary: "The maintainer says not to use BatchNotebook, marks it deprecated, and recommends runipy.",
    severity: "medium",
    replacement: "runipy",
    replacements: [
      {
        purl: "pkg:pypi/runipy",
        name: "runipy",
        kind: "alternative",
        note: "The BatchNotebook maintainer directs users to runipy. Verify runtime and notebook compatibility before switching.",
      },
    ],
    sources: [
      {
        title: "BatchNotebook deprecation notice",
        url: "https://pypi.org/project/BatchNotebook/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/BatchNotebook/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve notebook input and output paths, cell execution order, timeouts, errors, kernel selection, and rendered report artifacts.",
      ],
      steps: [
        {
          id: "replace-batchnotebook",
          title: "Replace BatchNotebook",
          instructions:
            "Move notebook execution to runipy as recommended by the maintainer, or to the maintained notebook execution facility selected by the project, then remove BatchNotebook.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "python -m pytest",
          purpose: "Run notebook execution, timeout, failure, output, and project tests when defined.",
        },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "batchnotebook" }],
    "x-python": { kind: "package", package: "batchnotebook" },
  },
  {
    id: "python.package.llama-index-experimental.eol",
    ecosystem: "python",
    purl: "pkg:pypi/llama-index-experimental",
    vers: "vers:pypi/*",
    event: "end-of-life",
    title: "llama-index-experimental is no longer maintained",
    summary:
      "The maintainer states that llama-index-experimental is deprecated, no longer maintained, and will receive no further updates or bug fixes.",
    severity: "high",
    sources: [
      {
        title: "llama-index-experimental lifecycle notice",
        url: "https://pypi.org/project/llama-index-experimental/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/llama-index-experimental/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve data connectors, indexes, query behavior, prompts, model configuration, serialization, and observability used by the application.",
      ],
      steps: [
        {
          id: "replace-llama-index-experimental",
          title: "Replace experimental integrations",
          instructions:
            "Inventory the experimental APIs in use, select maintained LlamaIndex or alternative implementations for each, migrate call sites, then remove the package.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "python -m pytest",
          purpose: "Run indexing, retrieval, generation, persistence, and project tests when defined.",
        },
      ],
    },
    "x-python": { kind: "package", package: "llama-index-experimental" },
  },
  {
    id: "python.package.superlinked.deprecated",
    ecosystem: "python",
    purl: "pkg:pypi/superlinked",
    vers: "vers:pypi/*",
    event: "deprecated",
    title: "superlinked is deprecated for new projects",
    summary:
      "Superlinked marks its legacy Python framework deprecated for new projects and directs new development to SIE and sie-sdk.",
    severity: "medium",
    replacement: "SIE and sie-sdk",
    replacements: [
      {
        purl: "pkg:pypi/sie-sdk",
        name: "sie-sdk",
        kind: "successor",
        note: "The maintainer recommends SIE for new work. Run a SIE server and follow its SDK migration guidance.",
      },
    ],
    requires: { python: "3.12" },
    sources: [
      {
        title: "superlinked legacy framework notice",
        url: "https://pypi.org/project/superlinked/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/superlinked/",
        archivedAt: "2026-10-16",
      },
      { title: "SIE SDK package metadata", url: "https://pypi.org/project/sie-sdk/", accessedAt: "2026-11-28" },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "SIE is not a drop-in replacement; preserve schemas, indexing, storage, vector search, query weighting, model behavior, and deployment requirements explicitly.",
      ],
      steps: [
        {
          id: "replace-superlinked",
          title: "Redesign on SIE where appropriate",
          instructions:
            "Map legacy framework responsibilities to SIE Server and sie-sdk, redesign incompatible application layers, migrate data and queries, then remove superlinked only after parity is proven.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "python -m pytest",
          purpose: "Run indexing, retrieval, ranking, storage, deployment, and project tests when defined.",
        },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "superlinked" }],
    "x-python": { kind: "package", package: "superlinked" },
  },
  {
    id: "python.package.cmip-ref.eol",
    ecosystem: "python",
    purl: "pkg:pypi/cmip-ref",
    vers: "vers:pypi/*",
    event: "end-of-life",
    title: "cmip_ref was renamed and is no longer maintained",
    summary: "The maintainers state that cmip_ref is deprecated, no longer maintained, and renamed to climate-ref.",
    severity: "high",
    replacement: "climate-ref",
    sources: [
      {
        title: "cmip_ref rename and maintenance notice",
        url: "https://pypi.org/project/cmip-ref/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/cmip-ref/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve configuration, climate data inputs, diagnostics, output formats, provenance, and command behavior.",
      ],
      steps: [
        {
          id: "replace-cmip-ref",
          title: "Move to climate-ref",
          instructions:
            "Replace cmip_ref with climate-ref, update imports from cmip_ref to climate_ref, and translate any changed configuration or commands.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "python -m pytest",
          purpose: "Run climate data, diagnostics, output, command, and project tests when defined.",
        },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "cmip_ref" }],
    "x-python": { kind: "package", package: "cmip-ref" },
    replacements: [{ purl: "pkg:pypi/climate-ref", name: "climate-ref", kind: "successor" }],
  },
  {
    id: "python.package.headroom-cli.eol",
    ecosystem: "python",
    purl: "pkg:pypi/headroom-cli",
    vers: "vers:pypi/*",
    event: "end-of-life",
    title: "headroom-cli was renamed and is no longer maintained",
    summary: "The maintainer states that headroom-cli is no longer maintained and development continues as quotagauge.",
    severity: "high",
    replacement: "quotagauge",
    sources: [
      {
        title: "headroom-cli rename and migration notice",
        url: "https://pypi.org/project/headroom-cli/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/headroom-cli/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve provider configuration, usage history, statusline and hook integration, CLI behavior, and the existing ~/.headroom state.",
      ],
      steps: [
        {
          id: "replace-headroom-cli",
          title: "Move to quotagauge",
          instructions:
            "Install quotagauge, run its initialization for configured providers, verify settings rewrites and state migration, then uninstall headroom-cli.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "quotagauge init --all",
          purpose: "Initialize integrations and exercise the maintainer-provided state migration.",
        },
      ],
    },
    "x-python": { kind: "package", package: "headroom-cli" },
    replacements: [{ purl: "pkg:pypi/quotagauge", name: "quotagauge", kind: "successor" }],
  },
  {
    id: "python.package.agentops-toolkit.eol",
    ecosystem: "python",
    purl: "pkg:pypi/agentops-toolkit",
    vers: "vers:pypi/*",
    event: "end-of-life",
    title: "agentops-toolkit was renamed and is no longer maintained",
    summary:
      "The maintainer states that agentops-toolkit is no longer maintained and now ships as agentops-accelerator.",
    severity: "high",
    replacement: "agentops-accelerator",
    sources: [
      {
        title: "agentops-toolkit rename notice",
        url: "https://pypi.org/project/agentops-toolkit/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/agentops-toolkit/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve the agentops import path, CLI entrypoints, public APIs, configuration, telemetry, and stored project state.",
      ],
      steps: [
        {
          id: "replace-agentops-toolkit",
          title: "Move to agentops-accelerator",
          instructions:
            "Replace the distribution with agentops-accelerator while retaining existing agentops imports and verifying CLI and public API compatibility.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python -m pytest", purpose: "Run AgentOps API, CLI, telemetry, and project tests when defined." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "agentops" }],
    "x-python": { kind: "package", package: "agentops-toolkit" },
    replacements: [{ purl: "pkg:pypi/agentops-accelerator", name: "agentops-accelerator", kind: "successor" }],
  },
  {
    id: "python.package.aiohttp-valera-validator.eol",
    ecosystem: "python",
    purl: "pkg:pypi/aiohttp-valera-validator",
    vers: "vers:pypi/*",
    event: "end-of-life",
    title: "aiohttp-valera-validator was renamed and is no longer maintained",
    summary:
      "The maintainer states that aiohttp-valera-validator is no longer maintained and was renamed to aiohttp-d42-validator.",
    severity: "high",
    replacement: "aiohttp-d42-validator",
    sources: [
      {
        title: "aiohttp-valera-validator rename notice",
        url: "https://pypi.org/project/aiohttp-valera-validator/",
        accessedAt: "2026-10-16",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://pypi.org/project/aiohttp-valera-validator/",
        archivedAt: "2026-10-16",
      },
    ],
    provenance: {
      observedAt: "2026-10-16",
      reviewedAt: "2026-10-16",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve request parameter, query, body, and response validation; schema semantics; aiohttp middleware behavior; and error responses.",
      ],
      steps: [
        {
          id: "replace-aiohttp-valera-validator",
          title: "Move to aiohttp-d42-validator",
          instructions:
            "Replace the distribution, update imports to aiohttp_d42_validator, and translate schemas and decorators to the renamed package.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "python -m pytest",
          purpose: "Run valid and invalid request, schema, response, middleware, and project tests when defined.",
        },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "aiohttp_valera_validator" }],
    "x-python": { kind: "package", package: "aiohttp-valera-validator" },
    replacements: [{ purl: "pkg:pypi/aiohttp-d42-validator", name: "aiohttp-d42-validator", kind: "successor" }],
  },
  {
    id: "python.runtime.eol-3.10-and-older",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/<3.11",
    event: "end-of-life",
    title: "Python 3.10 and older are end-of-life",
    summary: "These Python release lines no longer receive security or bug fixes from the Python core team.",
    severity: "high",
    replacement: "A supported Python release",
    replacements: [
      {
        purl: "pkg:generic/python",
        vers: "vers:pypi/>=3.11|<3.12",
        name: "Python 3.11",
        kind: "upgrade",
        note: "Scheduled maintenance ends in October 2027.",
      },
    ],
    deadline: "2026-10-01",
    "x-release-line-deadlines": {
      "2.6": "2013-10-29",
      "2.7": "2020-01-01",
      "3.0": "2009-06-27",
      "3.1": "2012-04-09",
      "3.2": "2016-02-20",
      "3.3": "2017-09-29",
      "3.4": "2019-03-18",
      "3.5": "2020-09-30",
      "3.6": "2021-12-23",
      "3.7": "2023-06-27",
      "3.8": "2024-10-07",
      "3.9": "2025-10-31",
      "3.10": "2026-10-01",
    },
    sources: [
      {
        title: "Status of Python versions",
        url: "https://devguide.python.org/versions/",
        accessedAt: "2026-12-03",
        archiveUrl: "https://web.archive.org/web/20261016000000/https://devguide.python.org/versions/",
        archivedAt: "2026-10-16",
      },
      {
        title: "Python release cycle (machine-readable)",
        url: "https://peps.python.org/api/release-cycle.json",
        accessedAt: "2026-12-03",
        archiveUrl: "https://web.archive.org/web/20261017000000/https://peps.python.org/api/release-cycle.json",
        archivedAt: "2026-10-17",
        pointer: "/3.10/end_of_life",
      },
      {
        title: "PEP 619 — Python 3.10 release schedule",
        url: "https://peps.python.org/pep-0619/",
        accessedAt: "2026-12-03",
        archiveUrl: "https://web.archive.org/web/20261017000000/https://peps.python.org/pep-0619/",
        archivedAt: "2026-10-17",
      },
    ],
    provenance: {
      observedAt: "2026-10-17",
      reviewedAt: "2026-12-03",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "python-release-cycle",
    },
    migration: {
      constraints: [
        "Keep project metadata, local version files, CI matrices, containers, and deployment runtimes on a mutually supported Python version.",
        "Confirm binary wheels and framework dependencies support the selected Python release.",
      ],
      steps: [
        {
          id: "update-python-declaration",
          title: "Update the Python requirement",
          instructions: "Raise the reported requires-python range or pinned runtime to a supported Python release.",
          targets: "declaration",
        },
        {
          id: "align-python-runtimes",
          title: "Align runtime surfaces",
          instructions: "Update matching version files, CI matrices, container images, and deployment configuration.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python --version", purpose: "Confirm the active Python runtime is supported." },
        { command: "python -m pytest", purpose: "Run the Python test suite on the target runtime." },
        { command: "python -m pip check", purpose: "Check installed dependency compatibility." },
      ],
    },
    "x-python": { kind: "runtime", maximumVersion: "3.10" },
  },
  {
    id: "python.runtime.eol-3.11",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.11|<3.12",
    event: "scheduled-end-of-life",
    title: "Python 3.11 reaches end-of-life in October 2027",
    summary:
      "The Python release cycle schedules Python 3.11 end of life as 2027-10 (month precision; no day-of-month is published). Security fixes from the Python core team stop after that month.",
    severity: "low",
    replacement: "A supported Python release",
    replacements: [
      {
        purl: "pkg:generic/python",
        vers: "vers:pypi/>=3.12|<3.13",
        name: "Python 3.12",
        kind: "upgrade",
        note: "Scheduled maintenance ends in October 2028.",
      },
    ],
    deadline: "2027-10-31",
    sources: [
      { title: "Status of Python versions", url: "https://devguide.python.org/versions/", accessedAt: "2026-12-03" },
      {
        title: "Python release cycle (machine-readable)",
        url: "https://peps.python.org/api/release-cycle.json",
        accessedAt: "2026-12-03",
      },
      {
        title: "PEP 664 — Python 3.11 release schedule",
        url: "https://peps.python.org/pep-0664/",
        accessedAt: "2026-12-03",
      },
    ],
    provenance: {
      observedAt: "2026-11-15",
      reviewedAt: "2026-12-03",
      reviewer: "codex-agent",
      method: "manual",
      reviewers: ["codex-agent"],
    },
    migration: {
      constraints: [
        "Keep project metadata, local version files, CI matrices, containers, and deployment runtimes on a mutually supported Python version.",
        "Confirm binary wheels and framework dependencies support the selected Python release.",
      ],
      steps: [
        {
          id: "update-python-declaration",
          title: "Update the Python requirement",
          instructions: "Raise the reported requires-python range or pinned runtime to a supported Python release.",
          targets: "declaration",
        },
        {
          id: "align-python-runtimes",
          title: "Align runtime surfaces",
          instructions: "Update matching version files, CI matrices, container images, and deployment configuration.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python --version", purpose: "Confirm the active Python runtime is supported." },
        { command: "python -m pytest", purpose: "Run the Python test suite on the target runtime." },
        { command: "python -m pip check", purpose: "Check installed dependency compatibility." },
      ],
    },
    "x-python": { kind: "runtime", maximumVersion: "3.11", scheduled: true, endOfLifeMonth: "2027-10" },
  },
  {
    id: "python.runtime.eol-3.12",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12|<3.13",
    event: "scheduled-end-of-life",
    title: "Python 3.12 reaches end-of-life in October 2028",
    summary:
      "The Python release cycle schedules Python 3.12 end of life as 2028-10 (month precision; no day-of-month is published). Security fixes from the Python core team stop after that month.",
    severity: "low",
    replacement: "A supported Python release",
    replacements: [
      {
        purl: "pkg:generic/python",
        vers: "vers:pypi/>=3.13|<3.14",
        name: "Python 3.13",
        kind: "upgrade",
        note: "Scheduled maintenance ends in October 2029.",
      },
    ],
    deadline: "2028-10-31",
    sources: [
      { title: "Status of Python versions", url: "https://devguide.python.org/versions/", accessedAt: "2026-12-03" },
      {
        title: "Python release cycle (machine-readable)",
        url: "https://peps.python.org/api/release-cycle.json",
        accessedAt: "2026-12-03",
      },
      {
        title: "PEP 693 — Python 3.12 release schedule",
        url: "https://peps.python.org/pep-0693/",
        accessedAt: "2026-12-03",
      },
    ],
    provenance: {
      observedAt: "2026-11-15",
      reviewedAt: "2026-12-03",
      reviewer: "codex-agent",
      method: "manual",
      reviewers: ["codex-agent"],
    },
    migration: {
      constraints: [
        "Keep project metadata, local version files, CI matrices, containers, and deployment runtimes on a mutually supported Python version.",
        "Confirm binary wheels and framework dependencies support the selected Python release.",
      ],
      steps: [
        {
          id: "update-python-declaration",
          title: "Update the Python requirement",
          instructions: "Raise the reported requires-python range or pinned runtime to a supported Python release.",
          targets: "declaration",
        },
        {
          id: "align-python-runtimes",
          title: "Align runtime surfaces",
          instructions: "Update matching version files, CI matrices, container images, and deployment configuration.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python --version", purpose: "Confirm the active Python runtime is supported." },
        { command: "python -m pytest", purpose: "Run the Python test suite on the target runtime." },
        { command: "python -m pip check", purpose: "Check installed dependency compatibility." },
      ],
    },
    "x-python": { kind: "runtime", maximumVersion: "3.12", scheduled: true, endOfLifeMonth: "2028-10" },
  },
  {
    id: "python.runtime.eol-3.13",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13|<3.14",
    event: "scheduled-end-of-life",
    title: "Python 3.13 reaches end-of-life in October 2029",
    summary:
      "The Python release cycle schedules Python 3.13 end of life as 2029-10 (month precision; no day-of-month is published). Security fixes from the Python core team stop after that month.",
    severity: "low",
    replacement: "A supported Python release",
    replacements: [
      {
        purl: "pkg:generic/python",
        vers: "vers:pypi/>=3.14|<3.15",
        name: "Python 3.14",
        kind: "upgrade",
        note: "Scheduled maintenance ends in October 2030.",
      },
    ],
    deadline: "2029-10-31",
    sources: [
      { title: "Status of Python versions", url: "https://devguide.python.org/versions/", accessedAt: "2026-12-03" },
      {
        title: "Python release cycle (machine-readable)",
        url: "https://peps.python.org/api/release-cycle.json",
        accessedAt: "2026-12-03",
      },
      {
        title: "PEP 719 — Python 3.13 release schedule",
        url: "https://peps.python.org/pep-0719/",
        accessedAt: "2026-12-03",
      },
    ],
    provenance: {
      observedAt: "2026-11-15",
      reviewedAt: "2026-12-03",
      reviewer: "codex-agent",
      method: "manual",
      reviewers: ["codex-agent"],
    },
    migration: {
      constraints: [
        "Keep project metadata, local version files, CI matrices, containers, and deployment runtimes on a mutually supported Python version.",
        "Confirm binary wheels and framework dependencies support the selected Python release.",
      ],
      steps: [
        {
          id: "update-python-declaration",
          title: "Update the Python requirement",
          instructions: "Raise the reported requires-python range or pinned runtime to a supported Python release.",
          targets: "declaration",
        },
        {
          id: "align-python-runtimes",
          title: "Align runtime surfaces",
          instructions: "Update matching version files, CI matrices, container images, and deployment configuration.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python --version", purpose: "Confirm the active Python runtime is supported." },
        { command: "python -m pytest", purpose: "Run the Python test suite on the target runtime." },
        { command: "python -m pip check", purpose: "Check installed dependency compatibility." },
      ],
    },
    "x-python": { kind: "runtime", maximumVersion: "3.13", scheduled: true, endOfLifeMonth: "2029-10" },
  },
  {
    id: "python.runtime.eol-3.14",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.14|<3.15",
    event: "scheduled-end-of-life",
    title: "Python 3.14 reaches end-of-life in October 2030",
    summary:
      "The Python release cycle schedules Python 3.14 end of life as 2030-10 (month precision; no day-of-month is published). Security fixes from the Python core team stop after that month.",
    severity: "low",
    replacement: "A supported Python release",
    replacements: [
      {
        purl: "pkg:generic/python",
        vers: "vers:pypi/>=3.15|<3.16",
        name: "Python 3.15",
        kind: "upgrade",
        note: "Scheduled maintenance ends in October 2031.",
      },
    ],
    deadline: "2030-10-31",
    sources: [
      { title: "Status of Python versions", url: "https://devguide.python.org/versions/", accessedAt: "2026-12-03" },
      {
        title: "Python release cycle (machine-readable)",
        url: "https://peps.python.org/api/release-cycle.json",
        accessedAt: "2026-12-03",
      },
      {
        title: "PEP 745 — Python 3.14 release schedule",
        url: "https://peps.python.org/pep-0745/",
        accessedAt: "2026-12-03",
      },
    ],
    provenance: {
      observedAt: "2026-11-15",
      reviewedAt: "2026-12-03",
      reviewer: "codex-agent",
      method: "manual",
      reviewers: ["codex-agent"],
    },
    migration: {
      constraints: [
        "Keep project metadata, local version files, CI matrices, containers, and deployment runtimes on a mutually supported Python version.",
        "Confirm binary wheels and framework dependencies support the selected Python release.",
      ],
      steps: [
        {
          id: "update-python-declaration",
          title: "Update the Python requirement",
          instructions: "Raise the reported requires-python range or pinned runtime to a supported Python release.",
          targets: "declaration",
        },
        {
          id: "align-python-runtimes",
          title: "Align runtime surfaces",
          instructions: "Update matching version files, CI matrices, container images, and deployment configuration.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python --version", purpose: "Confirm the active Python runtime is supported." },
        { command: "python -m pytest", purpose: "Run the Python test suite on the target runtime." },
        { command: "python -m pip check", purpose: "Check installed dependency compatibility." },
      ],
    },
    "x-python": { kind: "runtime", maximumVersion: "3.14", scheduled: true, endOfLifeMonth: "2030-10" },
  },
  {
    id: "python.runtime.eol-3.15",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.15|<3.16",
    event: "scheduled-end-of-life",
    title: "Python 3.15 reaches end-of-life in October 2031",
    summary:
      "The Python release cycle schedules Python 3.15 end of life as 2031-10 (month precision; no day-of-month is published). Security fixes from the Python core team stop after that month.",
    severity: "low",
    replacement: "A supported Python release",
    deadline: "2031-10-31",
    sources: [
      { title: "Status of Python versions", url: "https://devguide.python.org/versions/", accessedAt: "2026-11-15" },
      {
        title: "Python release cycle (machine-readable)",
        url: "https://peps.python.org/api/release-cycle.json",
        accessedAt: "2026-11-15",
      },
      {
        title: "PEP 790 — Python 3.15 release schedule",
        url: "https://peps.python.org/pep-0790/",
        accessedAt: "2026-11-15",
      },
    ],
    provenance: { observedAt: "2026-11-15", reviewedAt: "2026-11-15", reviewer: "unreviewed", method: "manual" },
    migration: {
      constraints: [
        "Keep project metadata, local version files, CI matrices, containers, and deployment runtimes on a mutually supported Python version.",
        "Confirm binary wheels and framework dependencies support the selected Python release.",
      ],
      steps: [
        {
          id: "update-python-declaration",
          title: "Update the Python requirement",
          instructions: "Raise the reported requires-python range or pinned runtime to a supported Python release.",
          targets: "declaration",
        },
        {
          id: "align-python-runtimes",
          title: "Align runtime surfaces",
          instructions: "Update matching version files, CI matrices, container images, and deployment configuration.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python --version", purpose: "Confirm the active Python runtime is supported." },
        { command: "python -m pytest", purpose: "Run the Python test suite on the target runtime." },
        { command: "python -m pip check", purpose: "Check installed dependency compatibility." },
      ],
    },
    "x-python": { kind: "runtime", maximumVersion: "3.15", scheduled: true, endOfLifeMonth: "2031-10" },
  },
  {
    id: "python.runtime.eol-3.16",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.16|<3.17",
    event: "scheduled-end-of-life",
    title: "Python 3.16 reaches end-of-life in October 2032",
    summary:
      "The Python release cycle schedules Python 3.16 end of life as 2032-10 (month precision; no day-of-month is published). Security fixes from the Python core team stop after that month.",
    severity: "low",
    replacement: "A supported Python release",
    deadline: "2032-10-31",
    sources: [
      { title: "Status of Python versions", url: "https://devguide.python.org/versions/", accessedAt: "2026-11-27" },
      {
        title: "Python release cycle (machine-readable)",
        url: "https://peps.python.org/api/release-cycle.json",
        accessedAt: "2026-11-27",
      },
      {
        title: "PEP 826 — Python 3.16 release schedule",
        url: "https://peps.python.org/pep-0826/",
        accessedAt: "2026-11-27",
      },
    ],
    provenance: { observedAt: "2026-11-27", reviewedAt: "2026-11-27", reviewer: "arminazimi", method: "manual" },
    migration: {
      constraints: [
        "Keep project metadata, local version files, CI matrices, containers, and deployment runtimes on a mutually supported Python version.",
        "Confirm binary wheels and framework dependencies support the selected Python release.",
      ],
      steps: [
        {
          id: "update-python-declaration",
          title: "Update the Python requirement",
          instructions: "Raise the reported requires-python range or pinned runtime to a supported Python release.",
          targets: "declaration",
        },
        {
          id: "align-python-runtimes",
          title: "Align runtime surfaces",
          instructions: "Update matching version files, CI matrices, container images, and deployment configuration.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python --version", purpose: "Confirm the active Python runtime is supported." },
        { command: "python -m pytest", purpose: "Run the Python test suite on the target runtime." },
        { command: "python -m pip check", purpose: "Check installed dependency compatibility." },
      ],
    },
    "x-python": { kind: "runtime", maximumVersion: "3.16", scheduled: true, endOfLifeMonth: "2032-10" },
  },
  {
    id: "python.package.argparse.archived",
    ecosystem: "python",
    purl: "pkg:pypi/argparse",
    vers: "vers:pypi/*",
    event: "end-of-life",
    title: "argparse is archived on PyPI",
    summary: "PyPI marks argparse as archived: the project does not expect to be updated in the future.",
    severity: "medium",
    sources: [
      {
        title: "argparse on PyPI",
        url: "https://pypi.org/project/argparse/",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://pypi.org/project/argparse/",
        archivedAt: "2026-10-20",
      },
      {
        title: "argparse project status (PyPI Simple API)",
        url: "https://pypi.org/simple/argparse/",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://pypi.org/simple/argparse/",
        archivedAt: "2026-10-20",
      },
      {
        title: "Project status markers (PEP 792)",
        url: "https://packaging.python.org/specifications/project-status-markers/",
        accessedAt: "2026-10-20",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://packaging.python.org/specifications/project-status-markers/",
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
    "x-python": { kind: "package", package: "argparse" },
    migration: {
      constraints: [
        "Preserve behavior while removing argparse; PyPI says the project does not expect to be updated, so it will not receive fixes or support for newer Python releases.",
      ],
      steps: [
        {
          id: "replace-argparse",
          title: "Replace argparse",
          instructions:
            "Remove argparse from requirements, pyproject.toml, and lock files and replace it with a maintained alternative (often the standard library or the project that superseded it), then update the imports.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
        { command: "python -m pytest", purpose: "Run the test suite without the archived distribution." },
      ],
    },
  },
  {
    id: "python.package.enum.archived",
    ecosystem: "python",
    purl: "pkg:pypi/enum",
    vers: "vers:pypi/*",
    event: "end-of-life",
    title: "enum is archived on PyPI",
    summary: "PyPI marks enum as archived: the project does not expect to be updated in the future.",
    severity: "medium",
    sources: [
      {
        title: "enum on PyPI",
        url: "https://pypi.org/project/enum/",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://pypi.org/project/enum/",
        archivedAt: "2026-10-20",
      },
      {
        title: "enum project status (PyPI Simple API)",
        url: "https://pypi.org/simple/enum/",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://pypi.org/simple/enum/",
        archivedAt: "2026-10-20",
      },
      {
        title: "Project status markers (PEP 792)",
        url: "https://packaging.python.org/specifications/project-status-markers/",
        accessedAt: "2026-10-20",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://packaging.python.org/specifications/project-status-markers/",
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
    "x-python": { kind: "package", package: "enum" },
    migration: {
      constraints: [
        "Preserve behavior while removing enum; PyPI says the project does not expect to be updated, so it will not receive fixes or support for newer Python releases.",
      ],
      steps: [
        {
          id: "replace-enum",
          title: "Replace enum",
          instructions:
            "Remove enum from requirements, pyproject.toml, and lock files and replace it with a maintained alternative (often the standard library or the project that superseded it), then update the imports.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
        { command: "python -m pytest", purpose: "Run the test suite without the archived distribution." },
      ],
    },
  },
  {
    id: "python.package.google-cloud.archived",
    ecosystem: "python",
    purl: "pkg:pypi/google-cloud",
    vers: "vers:pypi/*",
    event: "end-of-life",
    title: "google-cloud is archived on PyPI",
    summary: "PyPI marks google-cloud as archived: the project does not expect to be updated in the future.",
    severity: "medium",
    sources: [
      {
        title: "google-cloud on PyPI",
        url: "https://pypi.org/project/google-cloud/",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://pypi.org/project/google-cloud/",
        archivedAt: "2026-10-20",
      },
      {
        title: "google-cloud project status (PyPI Simple API)",
        url: "https://pypi.org/simple/google-cloud/",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://pypi.org/simple/google-cloud/",
        archivedAt: "2026-10-20",
      },
      {
        title: "Project status markers (PEP 792)",
        url: "https://packaging.python.org/specifications/project-status-markers/",
        accessedAt: "2026-10-20",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://packaging.python.org/specifications/project-status-markers/",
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
    "x-python": { kind: "package", package: "google-cloud" },
    migration: {
      constraints: [
        "Preserve behavior while removing google-cloud; PyPI says the project does not expect to be updated, so it will not receive fixes or support for newer Python releases.",
      ],
      steps: [
        {
          id: "replace-google-cloud",
          title: "Replace google-cloud",
          instructions:
            "Remove google-cloud from requirements, pyproject.toml, and lock files and replace it with a maintained alternative (often the standard library or the project that superseded it), then update the imports.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
        { command: "python -m pytest", purpose: "Run the test suite without the archived distribution." },
      ],
    },
  },
  {
    id: "python.package.pathlib.archived",
    ecosystem: "python",
    purl: "pkg:pypi/pathlib",
    vers: "vers:pypi/*",
    event: "end-of-life",
    title: "pathlib is archived on PyPI",
    summary: "PyPI marks pathlib as archived: the project does not expect to be updated in the future.",
    severity: "medium",
    sources: [
      {
        title: "pathlib on PyPI",
        url: "https://pypi.org/project/pathlib/",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://pypi.org/project/pathlib/",
        archivedAt: "2026-10-20",
      },
      {
        title: "pathlib project status (PyPI Simple API)",
        url: "https://pypi.org/simple/pathlib/",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://pypi.org/simple/pathlib/",
        archivedAt: "2026-10-20",
      },
      {
        title: "Project status markers (PEP 792)",
        url: "https://packaging.python.org/specifications/project-status-markers/",
        accessedAt: "2026-10-20",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://packaging.python.org/specifications/project-status-markers/",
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
    "x-python": { kind: "package", package: "pathlib" },
    migration: {
      constraints: [
        "Preserve behavior while removing pathlib; PyPI says the project does not expect to be updated, so it will not receive fixes or support for newer Python releases.",
      ],
      steps: [
        {
          id: "replace-pathlib",
          title: "Replace pathlib",
          instructions:
            "Remove pathlib from requirements, pyproject.toml, and lock files and replace it with a maintained alternative (often the standard library or the project that superseded it), then update the imports.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
        { command: "python -m pytest", purpose: "Run the test suite without the archived distribution." },
      ],
    },
  },
  {
    id: "python.package.pil.archived",
    ecosystem: "python",
    purl: "pkg:pypi/pil",
    vers: "vers:pypi/*",
    event: "end-of-life",
    title: "PIL is archived on PyPI",
    summary: "PyPI marks PIL as archived: the project does not expect to be updated in the future.",
    severity: "medium",
    sources: [
      {
        title: "PIL on PyPI",
        url: "https://pypi.org/project/pil/",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://pypi.org/project/pil/",
        archivedAt: "2026-10-20",
      },
      {
        title: "PIL project status (PyPI Simple API)",
        url: "https://pypi.org/simple/pil/",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://pypi.org/simple/pil/",
        archivedAt: "2026-10-20",
      },
      {
        title: "Project status markers (PEP 792)",
        url: "https://packaging.python.org/specifications/project-status-markers/",
        accessedAt: "2026-10-20",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://packaging.python.org/specifications/project-status-markers/",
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
    "x-python": { kind: "package", package: "PIL" },
    migration: {
      constraints: [
        "Preserve behavior while removing pil; PyPI says the project does not expect to be updated, so it will not receive fixes or support for newer Python releases.",
      ],
      steps: [
        {
          id: "replace-pil",
          title: "Replace pil",
          instructions:
            "Remove pil from requirements, pyproject.toml, and lock files and replace it with a maintained alternative (often the standard library or the project that superseded it), then update the imports.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
        { command: "python -m pytest", purpose: "Run the test suite without the archived distribution." },
      ],
    },
  },
  {
    id: "python.package.typing.archived",
    ecosystem: "python",
    purl: "pkg:pypi/typing",
    vers: "vers:pypi/*",
    event: "end-of-life",
    title: "typing is archived on PyPI",
    summary: "PyPI marks typing as archived: the project does not expect to be updated in the future.",
    severity: "medium",
    sources: [
      {
        title: "typing on PyPI",
        url: "https://pypi.org/project/typing/",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://pypi.org/project/typing/",
        archivedAt: "2026-10-20",
      },
      {
        title: "typing project status (PyPI Simple API)",
        url: "https://pypi.org/simple/typing/",
        accessedAt: "2026-10-20",
        archiveUrl: "https://web.archive.org/web/20261020000000/https://pypi.org/simple/typing/",
        archivedAt: "2026-10-20",
      },
      {
        title: "Project status markers (PEP 792)",
        url: "https://packaging.python.org/specifications/project-status-markers/",
        accessedAt: "2026-10-20",
        archiveUrl:
          "https://web.archive.org/web/20261020000000/https://packaging.python.org/specifications/project-status-markers/",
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
    "x-python": { kind: "package", package: "typing" },
    migration: {
      constraints: [
        "Preserve behavior while removing typing; PyPI says the project does not expect to be updated, so it will not receive fixes or support for newer Python releases.",
      ],
      steps: [
        {
          id: "replace-typing",
          title: "Replace typing",
          instructions:
            "Remove typing from requirements, pyproject.toml, and lock files and replace it with a maintained alternative (often the standard library or the project that superseded it), then update the imports.",
          targets: "all",
        },
      ],
      verification: [
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
        { command: "python -m pytest", purpose: "Run the test suite without the archived distribution." },
      ],
    },
  },
  {
    id: "python.package.django-1.3.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=1.3|<1.4.dev0",
    event: "end-of-life",
    title: "Django 1.3 is end-of-life",
    summary:
      "The Django project lists the 1.3 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was February 26, 2013.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2013-02-26",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 1.3 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-1.4.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=1.4|<1.5.dev0",
    event: "end-of-life",
    title: "Django 1.4 LTS is end-of-life",
    summary:
      "The Django project lists the 1.4 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was October 1, 2015.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2015-10-01",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 1.4 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-1.5.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=1.5|<1.6.dev0",
    event: "end-of-life",
    title: "Django 1.5 is end-of-life",
    summary:
      "The Django project lists the 1.5 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was September 2, 2014.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2014-09-02",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 1.5 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-1.6.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=1.6|<1.7.dev0",
    event: "end-of-life",
    title: "Django 1.6 is end-of-life",
    summary:
      "The Django project lists the 1.6 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was April 1, 2015.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2015-04-01",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 1.6 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-1.7.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=1.7|<1.8.dev0",
    event: "end-of-life",
    title: "Django 1.7 is end-of-life",
    summary:
      "The Django project lists the 1.7 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was December 1, 2015.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2015-12-01",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 1.7 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-1.8.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=1.8|<1.9.dev0",
    event: "end-of-life",
    title: "Django 1.8 LTS is end-of-life",
    summary:
      "The Django project lists the 1.8 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was April 1, 2018.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2018-04-01",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 1.8 release notes (1.8.19)",
        url: "https://docs.djangoproject.com/en/1.8/releases/1.8.19/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/1.8/releases/1.8.19/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 1.8 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-1.9.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=1.9|<1.10.dev0",
    event: "end-of-life",
    title: "Django 1.9 is end-of-life",
    summary:
      "The Django project lists the 1.9 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was April 4, 2017.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2017-04-04",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 1.9 release notes (1.9.13)",
        url: "https://docs.djangoproject.com/en/1.9/releases/1.9.13/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/1.9/releases/1.9.13/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 1.9 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-1.10.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=1.10|<1.11.dev0",
    event: "end-of-life",
    title: "Django 1.10 is end-of-life",
    summary:
      "The Django project lists the 1.10 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was December 2, 2017.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2017-12-02",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 1.10 release notes (1.10.8)",
        url: "https://docs.djangoproject.com/en/1.10/releases/1.10.8/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/1.10/releases/1.10.8/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 1.10 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-1.11.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=1.11|<2.0.dev0",
    event: "end-of-life",
    title: "Django 1.11 LTS is end-of-life",
    summary:
      "The Django project lists the 1.11 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was April 1, 2020.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2020-04-01",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 1.11 release notes (1.11.29)",
        url: "https://docs.djangoproject.com/en/1.11/releases/1.11.29/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/1.11/releases/1.11.29/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 1.11 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-2.0.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=2.0|<2.1.dev0",
    event: "end-of-life",
    title: "Django 2.0 is end-of-life",
    summary:
      "The Django project lists the 2.0 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was April 1, 2019.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2019-04-01",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 2.0 release notes (2.0.13)",
        url: "https://docs.djangoproject.com/en/2.0/releases/2.0.13/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/2.0/releases/2.0.13/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 2.0 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-2.1.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=2.1|<2.2.dev0",
    event: "end-of-life",
    title: "Django 2.1 is end-of-life",
    summary:
      "The Django project lists the 2.1 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was December 2, 2019.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2019-12-02",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 2.1 release notes (2.1.15)",
        url: "https://docs.djangoproject.com/en/2.1/releases/2.1.15/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/2.1/releases/2.1.15/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 2.1 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-2.2.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=2.2|<3.0.dev0",
    event: "end-of-life",
    title: "Django 2.2 LTS is end-of-life",
    summary:
      "The Django project lists the 2.2 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was April 11, 2022.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2022-04-11",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 2.2 release notes (2.2.28)",
        url: "https://docs.djangoproject.com/en/2.2/releases/2.2.28/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/2.2/releases/2.2.28/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 2.2 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-3.0.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=3.0|<3.1.dev0",
    event: "end-of-life",
    title: "Django 3.0 is end-of-life",
    summary:
      "The Django project lists the 3.0 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was April 6, 2021.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2021-04-06",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 3.0 release notes (3.0.14)",
        url: "https://docs.djangoproject.com/en/3.0/releases/3.0.14/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/3.0/releases/3.0.14/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 3.0 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-3.1.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=3.1|<3.2.dev0",
    event: "end-of-life",
    title: "Django 3.1 is end-of-life",
    summary:
      "The Django project lists the 3.1 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was December 7, 2021.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2021-12-07",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 3.1 release notes (3.1.14)",
        url: "https://docs.djangoproject.com/en/3.1/releases/3.1.14/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/3.1/releases/3.1.14/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 3.1 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-3.2.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=3.2|<4.0.dev0",
    event: "end-of-life",
    title: "Django 3.2 LTS is end-of-life",
    summary:
      "The Django project lists the 3.2 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was April 1, 2024.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2024-04-01",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 3.2 release notes (3.2.25)",
        url: "https://docs.djangoproject.com/en/3.2/releases/3.2.25/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/3.2/releases/3.2.25/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 3.2 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-4.0.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=4.0|<4.1.dev0",
    event: "end-of-life",
    title: "Django 4.0 is end-of-life",
    summary:
      "The Django project lists the 4.0 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was April 1, 2023.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2023-04-01",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 4.0 release notes (4.0.10)",
        url: "https://docs.djangoproject.com/en/4.0/releases/4.0.10/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/4.0/releases/4.0.10/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 4.0 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-4.1.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=4.1|<4.2.dev0",
    event: "end-of-life",
    title: "Django 4.1 is end-of-life",
    summary:
      "The Django project lists the 4.1 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was December 1, 2023.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2023-12-01",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 4.1 release notes (4.1.13)",
        url: "https://docs.djangoproject.com/en/4.1/releases/4.1.13/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/4.1/releases/4.1.13/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 4.1 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-4.2.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=4.2|<5.0.dev0",
    event: "end-of-life",
    title: "Django 4.2 LTS is end-of-life",
    summary:
      "The Django project lists the 4.2 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was April 7, 2026.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2026-04-07",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 4.2 release notes (4.2.30)",
        url: "https://docs.djangoproject.com/en/4.2/releases/4.2.30/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/4.2/releases/4.2.30/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 4.2 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-5.0.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=5.0|<5.1.dev0",
    event: "end-of-life",
    title: "Django 5.0 is end-of-life",
    summary:
      "The Django project lists the 5.0 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was April 2, 2025.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2025-04-02",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.0 release notes (5.0.14)",
        url: "https://docs.djangoproject.com/en/5.0/releases/5.0.14/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.0/releases/5.0.14/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 5.0 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django-5.1.eol",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=5.1|<5.2.dev0",
    event: "end-of-life",
    title: "Django 5.1 is end-of-life",
    summary:
      "The Django project lists the 5.1 release series as unsupported: it no longer receives security updates or bug fixes, and its end of extended support was December 3, 2025.",
    severity: "high",
    replacement: "Django 5.2 LTS or a newer supported release",
    replacements: [{ purl: "pkg:pypi/django", vers: "vers:pypi/>=5.2|<5.3", name: "Django 5.2 LTS", kind: "upgrade" }],
    requires: { python: "3.10" },
    deadline: "2025-12-03",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://www.djangoproject.com/download/#supported-versions",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.1 release notes (5.1.15)",
        url: "https://docs.djangoproject.com/en/5.1/releases/5.1.15/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.1/releases/5.1.15/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django upgrade guide",
        url: "https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.djangoproject.com/en/5.2/howto/upgrade-version/",
        archivedAt: "2026-10-21",
      },
      {
        title: "Django 5.2 supported Python versions",
        url: "https://docs.djangoproject.com/en/5.2/releases/5.2/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Preserve models, migrations, settings, URL configuration, templates, and deployment configuration while changing the Django release series.",
        "Upgrade one feature release at a time, using the latest patch release of each series, as the Django upgrade guide recommends.",
        "Confirm the target Django series supports the Python release in use and that third-party packages support both Django and Python.",
      ],
      steps: [
        {
          id: "raise-django-requirement",
          title: "Raise the Django requirement",
          instructions:
            "Change the reported Django pin or requirement from 5.1 to the next release series on the upgrade path, ending at a supported series such as 5.2 LTS, then regenerate lock files.",
          targets: "declaration",
        },
        {
          id: "apply-release-notes",
          title: "Apply the release notes",
          instructions:
            "For each series crossed, read its release notes for backwards-incompatible changes and deprecations, resolve deprecation warnings, and update code that uses removed APIs.",
          targets: "usages",
        },
      ],
      verification: [
        { command: "python manage.py check", purpose: "Run Django's system checks against the upgraded project." },
        {
          command: "python -Wa manage.py test",
          purpose: "Run the project's test suite with deprecation warnings shown.",
        },
        { command: "python -m pip check", purpose: "Confirm the installed distributions have no broken requirements." },
      ],
    },
    usage: [{ kind: "import", language: "python", module: "django" }],
    "x-python": { kind: "package", package: "django" },
  },
  {
    id: "python.package.django.end-of-active-support-5.2",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=5.2|<5.3.dev0",
    event: "end-of-active-support",
    title: "Django 5.2 LTS mainstream support ended",
    summary:
      "Mainstream support for Django 5.2 LTS ended on December 3, 2025. Extended support still covers security fixes and data-loss bugs through April 2028.",
    severity: "medium",
    deadline: "2025-12-03",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-12-02",
      },
    ],
    provenance: { observedAt: "2026-12-02", reviewedAt: "2026-12-02", reviewer: "codex-agent", method: "manual" },
  },
  {
    id: "python.package.django.end-of-active-support-6.0",
    ecosystem: "python",
    purl: "pkg:pypi/django",
    vers: "vers:pypi/>=6.0|<6.1.dev0",
    event: "end-of-active-support",
    title: "Django 6.0 mainstream support ended",
    summary:
      "Mainstream support for Django 6.0 ended on August 4, 2026. Extended support still covers security fixes and data-loss bugs through April 2027.",
    severity: "medium",
    deadline: "2026-08-04",
    sources: [
      {
        title: "Django supported versions",
        url: "https://www.djangoproject.com/download/#supported-versions",
        accessedAt: "2026-12-02",
      },
    ],
    provenance: { observedAt: "2026-12-02", reviewedAt: "2026-12-02", reviewer: "codex-agent", method: "manual" },
  },
  {
    id: "python.package.urllib3.end-of-support-1.26",
    ecosystem: "python",
    purl: "pkg:pypi/urllib3",
    vers: "vers:pypi/>=1.26|<1.27.dev0",
    event: "end-of-support",
    title: "urllib3 1.26 is no longer maintained",
    summary:
      "The maintainers state that the urllib3 1.26.x release series is no longer maintained and will receive no new features or fixes.",
    severity: "high",
    sources: [
      {
        title: "urllib3 v2 Migration Guide: Sunsetting urllib3 1.26.x",
        url: "https://urllib3.readthedocs.io/en/stable/v2-migration-guide.html#sunsetting-urllib3-1-26-x",
        accessedAt: "2026-12-02",
      },
    ],
    provenance: { observedAt: "2026-12-02", reviewedAt: "2026-12-02", reviewer: "codex-agent", method: "manual" },
  },
  {
    id: "python.symbol.datetime.utcnow",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "deprecated",
    title: "datetime.utcnow is deprecated",
    summary:
      "Python 3.12 deprecates datetime.datetime.utcnow() and says to use timezone-aware objects to represent datetimes in UTC.",
    severity: "medium",
    replacement: "datetime.now(datetime.UTC)",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
      {
        title: "datetime documentation",
        url: "https://docs.python.org/3/library/datetime.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/library/datetime.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the call unchanged; check the replacement's argument and return-type differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Use an aware datetime",
          instructions:
            "Replace datetime.utcnow() with datetime.now(datetime.UTC); the result is timezone-aware, so check comparisons with naive datetimes.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "datetime", symbol: "datetime.utcnow", shape: "call" }],
  },
  {
    id: "python.symbol.datetime.utcfromtimestamp",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "deprecated",
    title: "datetime.utcfromtimestamp is deprecated",
    summary:
      "Python 3.12 deprecates datetime.datetime.utcfromtimestamp() and says to use timezone-aware objects to represent datetimes in UTC.",
    severity: "medium",
    replacement: "datetime.fromtimestamp(timestamp, datetime.UTC)",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
      {
        title: "datetime documentation",
        url: "https://docs.python.org/3/library/datetime.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/library/datetime.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the call unchanged; check the replacement's argument and return-type differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Use an aware datetime",
          instructions:
            "Replace datetime.utcfromtimestamp(ts) with datetime.fromtimestamp(ts, datetime.UTC); check comparisons with naive datetimes.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [
      { kind: "symbol", language: "python", module: "datetime", symbol: "datetime.utcfromtimestamp", shape: "call" },
    ],
  },
  {
    id: "python.symbol.asyncio.get-event-loop",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "deprecated",
    title: "asyncio.get_event_loop warns when it has to create a loop",
    summary:
      "In Python 3.12 the default event loop policy's get_event_loop() emits a DeprecationWarning when there is no current event loop and it decides to create one.",
    severity: "medium",
    replacement: "asyncio.run() at entry points, or asyncio.get_running_loop() inside coroutines",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the call unchanged; check the replacement's argument and return-type differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Stop creating loops implicitly",
          instructions: "Use asyncio.run(main()) at the entry point and asyncio.get_running_loop() inside coroutines.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "asyncio", symbol: "get_event_loop", shape: "call" }],
  },
  {
    id: "python.symbol.asyncio.child-watcher",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "deprecated",
    title: "asyncio child watcher functions are deprecated",
    summary:
      "Python 3.12 deprecates asyncio.set_child_watcher() and asyncio.get_child_watcher(), to be removed in Python 3.14; the event loop now uses the best available child watcher for each platform.",
    severity: "low",
    replacement: "Remove manual child watcher configuration",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
      {
        title: "Python deprecations: pending removal in 3.14",
        url: "https://docs.python.org/3/deprecations/pending-removal-in-3.14.html",
        accessedAt: "2026-10-21",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.python.org/3/deprecations/pending-removal-in-3.14.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the call unchanged; check the replacement's argument and return-type differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Remove child watcher setup",
          instructions: "Delete the calls; the event loop picks a child watcher for the platform.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [
      { kind: "symbol", language: "python", module: "asyncio", symbol: "set_child_watcher", shape: "call" },
      { kind: "symbol", language: "python", module: "asyncio", symbol: "get_child_watcher", shape: "call" },
    ],
  },
  {
    id: "python.symbol.pkgutil.find-loader",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "deprecated",
    title: "pkgutil.find_loader and get_loader are deprecated",
    summary: "Python 3.12 deprecates pkgutil.find_loader() and pkgutil.get_loader(), to be removed in Python 3.14.",
    severity: "medium",
    replacement: "importlib.util.find_spec()",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
      {
        title: "Python deprecations: pending removal in 3.14",
        url: "https://docs.python.org/3/deprecations/pending-removal-in-3.14.html",
        accessedAt: "2026-10-21",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.python.org/3/deprecations/pending-removal-in-3.14.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the call unchanged; check the replacement's argument and return-type differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Use find_spec",
          instructions:
            "Replace the call with importlib.util.find_spec(name) and read spec.loader if the loader is needed.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [
      { kind: "symbol", language: "python", module: "pkgutil", symbol: "find_loader", shape: "call" },
      { kind: "symbol", language: "python", module: "pkgutil", symbol: "get_loader", shape: "call" },
    ],
  },
  {
    id: "python.symbol.pty.master-open",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "deprecated",
    title: "pty.master_open and slave_open are deprecated",
    summary:
      "Python 3.12 gives the undocumented pty.master_open() and pty.slave_open() a DeprecationWarning, to be removed in Python 3.14.",
    severity: "low",
    replacement: "pty.openpty()",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
      {
        title: "Python deprecations: pending removal in 3.14",
        url: "https://docs.python.org/3/deprecations/pending-removal-in-3.14.html",
        accessedAt: "2026-10-21",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.python.org/3/deprecations/pending-removal-in-3.14.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the call unchanged; check the replacement's argument and return-type differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Use pty.openpty",
          instructions:
            "Replace both calls with a single pty.openpty() that returns the master and slave file descriptors.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [
      { kind: "symbol", language: "python", module: "pty", symbol: "master_open", shape: "call" },
      { kind: "symbol", language: "python", module: "pty", symbol: "slave_open", shape: "call" },
    ],
  },
  {
    id: "python.symbol.shutil.rmtree-onerror",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "deprecated",
    title: "The onerror argument of shutil.rmtree is deprecated",
    summary:
      "Python 3.12 deprecates the onerror argument of shutil.rmtree(); onexc is the same handler but receives the exception instance.",
    severity: "low",
    replacement: "onexc",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the call unchanged; check the replacement's argument and return-type differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Use onexc",
          instructions:
            "Rename onerror to onexc and change the handler to take (function, path, exception) instead of (function, path, exc_info).",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [
      {
        kind: "symbol",
        language: "python",
        module: "shutil",
        symbol: "rmtree",
        shape: "option",
        option: "onerror",
        argument: 2,
      },
    ],
  },
  {
    id: "python.symbol.locale.getdefaultlocale",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.11",
    event: "deprecated",
    title: "locale.getdefaultlocale is deprecated",
    summary: "Python 3.11 deprecates locale.getdefaultlocale(), to be removed in Python 3.15.",
    severity: "low",
    replacement: "locale.setlocale(), locale.getpreferredencoding(False), or locale.getlocale()",
    sources: [
      {
        title: "What's New in Python 3.11",
        url: "https://docs.python.org/3/whatsnew/3.11.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.11.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the call unchanged; check the replacement's argument and return-type differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Use the locale API",
          instructions:
            "Use locale.getlocale() for the current locale and locale.getpreferredencoding(False) for the encoding.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "locale", symbol: "getdefaultlocale", shape: "call" }],
  },
  {
    id: "python.symbol.ast.constant-nodes",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.8",
    event: "deprecated",
    title: "ast.Num, Str, Bytes, NameConstant and Ellipsis are deprecated",
    summary:
      "Python deprecates the ast.Num, ast.Str, ast.Bytes, ast.NameConstant and ast.Ellipsis node classes since 3.8; they emit a DeprecationWarning and are listed for removal in 3.14.",
    severity: "low",
    replacement: "ast.Constant",
    sources: [
      {
        title: "Python deprecations: pending removal in 3.14",
        url: "https://docs.python.org/3/deprecations/pending-removal-in-3.14.html",
        accessedAt: "2026-10-21",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.python.org/3/deprecations/pending-removal-in-3.14.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the call unchanged; check the replacement's argument and return-type differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Use ast.Constant",
          instructions:
            "Replace each class with ast.Constant and read .value instead of .n, .s or .value of the old node.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [
      { kind: "symbol", language: "python", module: "ast", symbol: "Num", shape: "reference" },
      { kind: "symbol", language: "python", module: "ast", symbol: "Str", shape: "reference" },
      { kind: "symbol", language: "python", module: "ast", symbol: "Bytes", shape: "reference" },
      { kind: "symbol", language: "python", module: "ast", symbol: "NameConstant", shape: "reference" },
      { kind: "symbol", language: "python", module: "ast", symbol: "Ellipsis", shape: "reference" },
    ],
  },
  {
    id: "python.symbol.unittest.make-suite",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "unittest.makeSuite, findTestCases and getTestCaseNames have been removed",
    summary:
      "Python 3.13 removed the unittest functions makeSuite(), findTestCases() and getTestCaseNames(), deprecated since Python 3.11, so calls raise AttributeError.",
    severity: "high",
    replacement: "The matching TestLoader methods: loadTestsFromTestCase(), loadTestsFromModule(), getTestCaseNames()",
    sources: [
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-21",
      },
      {
        title: "What's New in Python 3.11",
        url: "https://docs.python.org/3/whatsnew/3.11.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.11.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the call unchanged; check the replacement's argument and return-type differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Use TestLoader",
          instructions:
            "Call unittest.defaultTestLoader.loadTestsFromTestCase(cls), loadTestsFromModule(module) or getTestCaseNames(cls).",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [
      { kind: "symbol", language: "python", module: "unittest", symbol: "makeSuite", shape: "call" },
      { kind: "symbol", language: "python", module: "unittest", symbol: "findTestCases", shape: "call" },
      { kind: "symbol", language: "python", module: "unittest", symbol: "getTestCaseNames", shape: "call" },
    ],
  },
  {
    id: "python.symbol.imp.find-module",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Imp.find_module has been removed",
    summary: "Python 3.12 removed imp.find_module, so using it raises an error.",
    severity: "high",
    replacement: "importlib.util.find_spec()",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions: "Replace each reported use of imp.find_module with importlib.util.find_spec().",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "imp", symbol: "find_module", shape: "call" }],
  },
  {
    id: "python.symbol.imp.load-module",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Imp.load_module has been removed",
    summary: "Python 3.12 removed imp.load_module, so using it raises an error.",
    severity: "high",
    replacement: "importlib.import_module()",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions: "Replace each reported use of imp.load_module with importlib.import_module().",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "imp", symbol: "load_module", shape: "call" }],
  },
  {
    id: "python.symbol.imp.new-module",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Imp.new_module has been removed",
    summary: "Python 3.12 removed imp.new_module, so using it raises an error.",
    severity: "high",
    replacement: "types.ModuleType(name)",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions: "Replace each reported use of imp.new_module with types.ModuleType(name).",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "imp", symbol: "new_module", shape: "call" }],
  },
  {
    id: "python.symbol.imp.reload",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Imp.reload has been removed",
    summary: "Python 3.12 removed imp.reload, so using it raises an error.",
    severity: "high",
    replacement: "importlib.reload()",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions: "Replace each reported use of imp.reload with importlib.reload().",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "imp", symbol: "reload", shape: "call" }],
  },
  {
    id: "python.symbol.imp.cache-from-source",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Imp.cache_from_source has been removed",
    summary: "Python 3.12 removed imp.cache_from_source, so using it raises an error.",
    severity: "high",
    replacement: "importlib.util.cache_from_source()",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions: "Replace each reported use of imp.cache_from_source with importlib.util.cache_from_source().",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "imp", symbol: "cache_from_source", shape: "call" }],
  },
  {
    id: "python.symbol.imp.get-magic",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Imp.get_magic has been removed",
    summary: "Python 3.12 removed imp.get_magic, so using it raises an error.",
    severity: "high",
    replacement: "importlib.util.MAGIC_NUMBER",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions: "Replace each reported use of imp.get_magic with importlib.util.MAGIC_NUMBER.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "imp", symbol: "get_magic", shape: "call" }],
  },
  {
    id: "python.symbol.imp.get-suffixes",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Imp.get_suffixes has been removed",
    summary: "Python 3.12 removed imp.get_suffixes, so using it raises an error.",
    severity: "high",
    replacement: "importlib.machinery.SOURCE_SUFFIXES, EXTENSION_SUFFIXES and BYTECODE_SUFFIXES",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions:
            "Replace each reported use of imp.get_suffixes with importlib.machinery.SOURCE_SUFFIXES, EXTENSION_SUFFIXES and BYTECODE_SUFFIXES.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "imp", symbol: "get_suffixes", shape: "call" }],
  },
  {
    id: "python.symbol.imp.get-tag",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Imp.get_tag has been removed",
    summary: "Python 3.12 removed imp.get_tag, so using it raises an error.",
    severity: "high",
    replacement: "sys.implementation.cache_tag",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions: "Replace each reported use of imp.get_tag with sys.implementation.cache_tag.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "imp", symbol: "get_tag", shape: "call" }],
  },
  {
    id: "python.symbol.imp.source-from-cache",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Imp.source_from_cache has been removed",
    summary: "Python 3.12 removed imp.source_from_cache, so using it raises an error.",
    severity: "high",
    replacement: "importlib.util.source_from_cache()",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions: "Replace each reported use of imp.source_from_cache with importlib.util.source_from_cache().",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "imp", symbol: "source_from_cache", shape: "call" }],
  },
  {
    id: "python.symbol.imp.load-source",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Imp.load_source has been removed",
    summary: "Python 3.12 removed imp.load_source, so using it raises an error.",
    severity: "high",
    replacement: "importlib.machinery.SourceFileLoader with importlib.util.spec_from_file_location()",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions:
            "Replace each reported use of imp.load_source with importlib.machinery.SourceFileLoader with importlib.util.spec_from_file_location().",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "imp", symbol: "load_source", shape: "call" }],
  },
  {
    id: "python.symbol.importlib.util.set-package",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Importlib.util.set_package has been removed",
    summary: "Python 3.12 removed importlib.util.set_package, so using it raises an error.",
    severity: "high",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions:
            "Replace each reported use of importlib.util.set_package with code that no longer depends on it.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "importlib.util", symbol: "set_package", shape: "call" }],
  },
  {
    id: "python.symbol.importlib.util.set-loader",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Importlib.util.set_loader has been removed",
    summary: "Python 3.12 removed importlib.util.set_loader, so using it raises an error.",
    severity: "high",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions:
            "Replace each reported use of importlib.util.set_loader with code that no longer depends on it.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "importlib.util", symbol: "set_loader", shape: "call" }],
  },
  {
    id: "python.symbol.importlib.util.module-for-loader",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Importlib.util.module_for_loader has been removed",
    summary: "Python 3.12 removed importlib.util.module_for_loader, so using it raises an error.",
    severity: "high",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions:
            "Replace each reported use of importlib.util.module_for_loader with code that no longer depends on it.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [
      { kind: "symbol", language: "python", module: "importlib.util", symbol: "module_for_loader", shape: "call" },
    ],
  },
  {
    id: "python.symbol.locale.format",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Locale.format has been removed",
    summary: "Python 3.12 removed locale.format, so using it raises an error.",
    severity: "high",
    replacement: "locale.format_string()",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions: "Replace each reported use of locale.format with locale.format_string().",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "locale", symbol: "format", shape: "call" }],
  },
  {
    id: "python.symbol.ssl.wrap-socket",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Ssl.wrap_socket has been removed",
    summary: "Python 3.12 removed ssl.wrap_socket, so using it raises an error.",
    severity: "high",
    replacement: "an ssl.SSLContext and its wrap_socket() method",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions:
            "Replace each reported use of ssl.wrap_socket with an ssl.SSLContext and its wrap_socket() method.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "ssl", symbol: "wrap_socket", shape: "call" }],
  },
  {
    id: "python.symbol.ssl.match-hostname",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Ssl.match_hostname has been removed",
    summary: "Python 3.12 removed ssl.match_hostname, so using it raises an error.",
    severity: "high",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions: "Replace each reported use of ssl.match_hostname with code that no longer depends on it.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "ssl", symbol: "match_hostname", shape: "call" }],
  },
  {
    id: "python.symbol.ssl.rand-pseudo-bytes",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Ssl.RAND_pseudo_bytes has been removed",
    summary: "Python 3.12 removed ssl.RAND_pseudo_bytes, so using it raises an error.",
    severity: "high",
    replacement: "os.urandom() or ssl.RAND_bytes()",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions: "Replace each reported use of ssl.RAND_pseudo_bytes with os.urandom() or ssl.RAND_bytes().",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "ssl", symbol: "RAND_pseudo_bytes", shape: "call" }],
  },
  {
    id: "python.symbol.sqlite3.enable-shared-cache",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Sqlite3.enable_shared_cache has been removed",
    summary: "Python 3.12 removed sqlite3.enable_shared_cache, so using it raises an error.",
    severity: "high",
    replacement: "opening the database in URI mode with the cache=shared query parameter",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions:
            "Replace each reported use of sqlite3.enable_shared_cache with opening the database in URI mode with the cache=shared query parameter.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "sqlite3", symbol: "enable_shared_cache", shape: "call" }],
  },
  {
    id: "python.symbol.sqlite3.optimizedunicode",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Sqlite3.OptimizedUnicode has been removed",
    summary: "Python 3.12 removed sqlite3.OptimizedUnicode, so using it raises an error.",
    severity: "high",
    replacement: "str, which is also the default",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions: "Replace each reported use of sqlite3.OptimizedUnicode with str, which is also the default.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "sqlite3", symbol: "OptimizedUnicode", shape: "reference" }],
  },
  {
    id: "python.symbol.io.openwrapper",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Io.OpenWrapper has been removed",
    summary: "Python 3.12 removed io.OpenWrapper, so using it raises an error.",
    severity: "high",
    replacement: "open()",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions: "Replace each reported use of io.OpenWrapper with open().",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "io", symbol: "OpenWrapper", shape: "reference" }],
  },
  {
    id: "python.symbol.configparser.safeconfigparser",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "Configparser.SafeConfigParser has been removed",
    summary: "Python 3.12 removed configparser.SafeConfigParser, so using it raises an error.",
    severity: "high",
    replacement: "configparser.ConfigParser",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions: "Replace each reported use of configparser.SafeConfigParser with configparser.ConfigParser.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "configparser", symbol: "SafeConfigParser", shape: "call" }],
  },
  {
    id: "python.symbol.locale.resetlocale",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "Locale.resetlocale has been removed",
    summary: "Python 3.13 removed locale.resetlocale, so using it raises an error.",
    severity: "high",
    replacement: 'locale.setlocale(locale.LC_ALL, "")',
    sources: [
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions: 'Replace each reported use of locale.resetlocale with locale.setlocale(locale.LC_ALL, "").',
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "locale", symbol: "resetlocale", shape: "call" }],
  },
  {
    id: "python.symbol.webbrowser.macosx",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "Webbrowser.MacOSX has been removed",
    summary: "Python 3.13 removed webbrowser.MacOSX, so using it raises an error.",
    severity: "high",
    replacement: "webbrowser.MacOSXOSAScript",
    sources: [
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions: "Replace each reported use of webbrowser.MacOSX with webbrowser.MacOSXOSAScript.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "webbrowser", symbol: "MacOSX", shape: "reference" }],
  },
  {
    id: "python.symbol.urllib.request.urlopen-cafile",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The cafile, capath and cadefault parameters of urllib.request.urlopen have been removed",
    summary:
      "Python 3.13 removed the cafile, capath and cadefault parameters of urllib.request.urlopen, so using it raises an error.",
    severity: "high",
    replacement: "the context parameter with an ssl.SSLContext",
    sources: [
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions:
            "Replace each reported use of the cafile, capath and cadefault parameters of urllib.request.urlopen with the context parameter with an ssl.SSLContext.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [
      {
        kind: "symbol",
        language: "python",
        module: "urllib.request",
        symbol: "urlopen",
        shape: "option",
        option: "cafile",
      },
      {
        kind: "symbol",
        language: "python",
        module: "urllib.request",
        symbol: "urlopen",
        shape: "option",
        option: "capath",
      },
      {
        kind: "symbol",
        language: "python",
        module: "urllib.request",
        symbol: "urlopen",
        shape: "option",
        option: "cadefault",
      },
    ],
  },
  {
    id: "python.symbol.typing.bytestring",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.9",
    event: "deprecated",
    title: "Typing.ByteString is deprecated",
    summary: "Python 3.9 deprecates typing.ByteString, to be removed in Python 3.17.",
    severity: "low",
    replacement: "collections.abc.Buffer, or an explicit union",
    sources: [
      {
        title: "Python deprecations: pending removal in 3.17",
        url: "https://docs.python.org/3/deprecations/pending-removal-in-3.17.html",
        accessedAt: "2026-10-21",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.python.org/3/deprecations/pending-removal-in-3.17.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions:
            "Replace each reported use of typing.ByteString with collections.abc.Buffer, or an explicit union.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "typing", symbol: "ByteString", shape: "reference" }],
  },
  {
    id: "python.symbol.platform.java-ver",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "deprecated",
    title: "Platform.java_ver is deprecated",
    summary: "Python 3.13 deprecates platform.java_ver, to be removed in Python 3.15.",
    severity: "low",
    sources: [
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-21",
      },
      {
        title: "Python deprecations: pending removal in 3.15",
        url: "https://docs.python.org/3/deprecations/pending-removal-in-3.15.html",
        accessedAt: "2026-10-21",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.python.org/3/deprecations/pending-removal-in-3.15.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions: "Replace each reported use of platform.java_ver with code that no longer depends on it.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "platform", symbol: "java_ver", shape: "call" }],
  },
  {
    id: "python.symbol.ctypes.setpointertype",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "deprecated",
    title: "Ctypes.SetPointerType is deprecated",
    summary: "Python 3.13 deprecates ctypes.SetPointerType, to be removed in Python 3.15.",
    severity: "low",
    sources: [
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-21",
      },
      {
        title: "Python deprecations: pending removal in 3.15",
        url: "https://docs.python.org/3/deprecations/pending-removal-in-3.15.html",
        accessedAt: "2026-10-21",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.python.org/3/deprecations/pending-removal-in-3.15.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions: "Replace each reported use of ctypes.SetPointerType with code that no longer depends on it.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "ctypes", symbol: "SetPointerType", shape: "call" }],
  },
  {
    id: "python.symbol.glob.glob0",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "deprecated",
    title: "Glob.glob0 and glob.glob1 are deprecated",
    summary: "Python 3.13 deprecates glob.glob0 and glob.glob1.",
    severity: "low",
    replacement: "glob.glob() with a path-like root_dir",
    sources: [
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions:
            "Replace each reported use of glob.glob0 and glob.glob1 with glob.glob() with a path-like root_dir.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [
      { kind: "symbol", language: "python", module: "glob", symbol: "glob0", shape: "call" },
      { kind: "symbol", language: "python", module: "glob", symbol: "glob1", shape: "call" },
    ],
  },
  {
    id: "python.symbol.http.server.cgihttprequesthandler",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "deprecated",
    title: "Http.server.CGIHTTPRequestHandler is deprecated",
    summary: "Python 3.13 deprecates http.server.CGIHTTPRequestHandler, to be removed in Python 3.15.",
    severity: "low",
    sources: [
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-21",
      },
      {
        title: "Python deprecations: pending removal in 3.15",
        url: "https://docs.python.org/3/deprecations/pending-removal-in-3.15.html",
        accessedAt: "2026-10-21",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.python.org/3/deprecations/pending-removal-in-3.15.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions:
            "Replace each reported use of http.server.CGIHTTPRequestHandler with code that no longer depends on it.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [
      {
        kind: "symbol",
        language: "python",
        module: "http.server",
        symbol: "CGIHTTPRequestHandler",
        shape: "reference",
      },
    ],
  },
  {
    id: "python.symbol.sys.enablelegacywindowsfsencoding",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "deprecated",
    title: "Sys._enablelegacywindowsfsencoding is deprecated",
    summary: "Python 3.13 deprecates sys._enablelegacywindowsfsencoding, to be removed in Python 3.16.",
    severity: "low",
    replacement: "the PYTHONLEGACYWINDOWSFSENCODING environment variable",
    sources: [
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-21",
      },
      {
        title: "Python deprecations: pending removal in 3.16",
        url: "https://docs.python.org/3/deprecations/pending-removal-in-3.16.html",
        accessedAt: "2026-10-21",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.python.org/3/deprecations/pending-removal-in-3.16.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions:
            "Replace each reported use of sys._enablelegacywindowsfsencoding with the PYTHONLEGACYWINDOWSFSENCODING environment variable.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [
      { kind: "symbol", language: "python", module: "sys", symbol: "_enablelegacywindowsfsencoding", shape: "call" },
    ],
  },
  {
    id: "python.symbol.typing.no-type-check-decorator",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "deprecated",
    title: "Typing.no_type_check_decorator is deprecated",
    summary: "Python 3.13 deprecates typing.no_type_check_decorator, to be removed in Python 3.15.",
    severity: "low",
    sources: [
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-21",
        archiveUrl: "https://web.archive.org/web/20261021000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-21",
      },
      {
        title: "Python deprecations: pending removal in 3.15",
        url: "https://docs.python.org/3/deprecations/pending-removal-in-3.15.html",
        accessedAt: "2026-10-21",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.python.org/3/deprecations/pending-removal-in-3.15.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions:
            "Replace each reported use of typing.no_type_check_decorator with code that no longer depends on it.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [
      { kind: "symbol", language: "python", module: "typing", symbol: "no_type_check_decorator", shape: "reference" },
    ],
  },
  {
    id: "python.symbol.sysconfig.expand-makefile-vars",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.14",
    event: "deprecated",
    title: "Sysconfig.expand_makefile_vars is deprecated",
    summary: "Python 3.14 deprecates sysconfig.expand_makefile_vars, to be removed in Python 3.16.",
    severity: "low",
    replacement: "the vars argument of sysconfig.get_paths()",
    sources: [
      {
        title: "Python deprecations: pending removal in 3.16",
        url: "https://docs.python.org/3/deprecations/pending-removal-in-3.16.html",
        accessedAt: "2026-10-21",
        archiveUrl:
          "https://web.archive.org/web/20261021000000/https://docs.python.org/3/deprecations/pending-removal-in-3.16.html",
        archivedAt: "2026-10-21",
      },
    ],
    provenance: {
      observedAt: "2026-10-21",
      reviewedAt: "2026-10-21",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the usage",
          instructions:
            "Replace each reported use of sysconfig.expand_makefile_vars with the vars argument of sysconfig.get_paths().",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings as errors when pytest is used.",
        },
      ],
    },
    usage: [{ kind: "symbol", language: "python", module: "sysconfig", symbol: "expand_makefile_vars", shape: "call" }],
  },
  {
    id: "python.module.distutils.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "The distutils module was removed in Python 3.12",
    summary:
      "Python 3.12 removed distutils (PEP 632), so importing it raises ModuleNotFoundError; use setuptools or another build backend.",
    severity: "high",
    replacement: "setuptools",
    sources: [
      {
        title: "PEP 632 — Deprecate distutils module",
        url: "https://peps.python.org/pep-0632/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0632/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "distutils" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the distutils import",
          instructions: "Replace each reported import of distutils with setuptools.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.asynchat.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "The asynchat module was removed in Python 3.12",
    summary: "Python 3.12 removed the asynchat module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    replacement: "asyncio",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "asynchat" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the asynchat import",
          instructions: "Replace each reported import of asynchat with asyncio.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.asyncore.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "The asyncore module was removed in Python 3.12",
    summary: "Python 3.12 removed the asyncore module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    replacement: "asyncio",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "asyncore" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the asyncore import",
          instructions: "Replace each reported import of asyncore with asyncio.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.smtpd.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "The smtpd module was removed in Python 3.12",
    summary: "Python 3.12 removed the smtpd module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    replacement: "the aiosmtpd package",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "smtpd" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the smtpd import",
          instructions: "Replace each reported import of smtpd with the aiosmtpd package.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.imp.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "The imp module was removed in Python 3.12",
    summary: "Python 3.12 removed the imp module, so importing it raises ModuleNotFoundError; use importlib.",
    severity: "high",
    replacement: "importlib",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "Python 3.11 documentation: imp — Access the import internals",
        url: "https://docs.python.org/3.11/library/imp.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3.11/library/imp.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "imp" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the imp import",
          instructions: "Replace each reported import of imp with importlib.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.aifc.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The aifc module was removed in Python 3.13",
    summary: "Python 3.13 removed the aifc module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    replacement: "the soundfile package",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "aifc" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the aifc import",
          instructions: "Replace each reported import of aifc with the soundfile package.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.audioop.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The audioop module was removed in Python 3.13",
    summary: "Python 3.13 removed the audioop module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    replacement: "the audioop-lts package",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "audioop" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the audioop import",
          instructions: "Replace each reported import of audioop with the audioop-lts package.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.cgi.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The cgi module was removed in Python 3.13",
    summary: "Python 3.13 removed the cgi module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    replacement: "the multipart package or email.message",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "cgi" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the cgi import",
          instructions: "Replace each reported import of cgi with the multipart package or email.message.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.cgitb.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The cgitb module was removed in Python 3.13",
    summary: "Python 3.13 removed the cgitb module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    replacement: "traceback",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "cgitb" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the cgitb import",
          instructions: "Replace each reported import of cgitb with traceback.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.chunk.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The chunk module was removed in Python 3.13",
    summary: "Python 3.13 removed the chunk module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    replacement: "struct",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "chunk" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the chunk import",
          instructions: "Replace each reported import of chunk with struct.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.crypt.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The crypt module was removed in Python 3.13",
    summary: "Python 3.13 removed the crypt module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    replacement: "hashlib or a password-hashing library such as argon2-cffi",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "crypt" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the crypt import",
          instructions:
            "Replace each reported import of crypt with hashlib or a password-hashing library such as argon2-cffi.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.imghdr.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The imghdr module was removed in Python 3.13",
    summary: "Python 3.13 removed the imghdr module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    replacement: "the filetype package",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "imghdr" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the imghdr import",
          instructions: "Replace each reported import of imghdr with the filetype package.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.mailcap.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The mailcap module was removed in Python 3.13",
    summary: "Python 3.13 removed the mailcap module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    replacement: "mimetypes",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "mailcap" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the mailcap import",
          instructions: "Replace each reported import of mailcap with mimetypes.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.msilib.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The msilib module was removed in Python 3.13",
    summary: "Python 3.13 removed the msilib module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "msilib" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; replace the removed module with a maintained library or remove the dependency.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the msilib import",
          instructions: "Remove each reported import of msilib; it has no standard-library replacement.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.nis.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The nis module was removed in Python 3.13",
    summary: "Python 3.13 removed the nis module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "nis" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; replace the removed module with a maintained library or remove the dependency.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the nis import",
          instructions: "Remove each reported import of nis; it has no standard-library replacement.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.nntplib.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The nntplib module was removed in Python 3.13",
    summary: "Python 3.13 removed the nntplib module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "nntplib" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; replace the removed module with a maintained library or remove the dependency.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the nntplib import",
          instructions: "Remove each reported import of nntplib; it has no standard-library replacement.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.ossaudiodev.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The ossaudiodev module was removed in Python 3.13",
    summary: "Python 3.13 removed the ossaudiodev module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "ossaudiodev" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; replace the removed module with a maintained library or remove the dependency.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the ossaudiodev import",
          instructions: "Remove each reported import of ossaudiodev; it has no standard-library replacement.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.pipes.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The pipes module was removed in Python 3.13",
    summary: "Python 3.13 removed the pipes module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    replacement: "shlex.quote and subprocess",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "pipes" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the pipes import",
          instructions: "Replace each reported import of pipes with shlex.quote and subprocess.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.sndhdr.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The sndhdr module was removed in Python 3.13",
    summary: "Python 3.13 removed the sndhdr module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    replacement: "the filetype package",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "sndhdr" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the sndhdr import",
          instructions: "Replace each reported import of sndhdr with the filetype package.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.spwd.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The spwd module was removed in Python 3.13",
    summary: "Python 3.13 removed the spwd module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "spwd" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; replace the removed module with a maintained library or remove the dependency.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the spwd import",
          instructions: "Remove each reported import of spwd; it has no standard-library replacement.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.sunau.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The sunau module was removed in Python 3.13",
    summary: "Python 3.13 removed the sunau module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    replacement: "the soundfile package",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "sunau" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the sunau import",
          instructions: "Replace each reported import of sunau with the soundfile package.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.telnetlib.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The telnetlib module was removed in Python 3.13",
    summary: "Python 3.13 removed the telnetlib module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    replacement: "the telnetlib3 package",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "telnetlib" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the telnetlib import",
          instructions: "Replace each reported import of telnetlib with the telnetlib3 package.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.uu.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The uu module was removed in Python 3.13",
    summary: "Python 3.13 removed the uu module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    replacement: "base64",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "uu" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the uu import",
          instructions: "Replace each reported import of uu with base64.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.xdrlib.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The xdrlib module was removed in Python 3.13",
    summary: "Python 3.13 removed the xdrlib module (PEP 594), so importing it raises ModuleNotFoundError.",
    severity: "high",
    replacement: "struct",
    sources: [
      {
        title: "PEP 594 — Removing dead batteries from the standard library",
        url: "https://peps.python.org/pep-0594/",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://peps.python.org/pep-0594/",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "xdrlib" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the xdrlib import",
          instructions: "Replace each reported import of xdrlib with struct.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.module.lib2to3.removed",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.13",
    event: "removed",
    title: "The lib2to3 module was removed in Python 3.13",
    summary:
      "Python 3.13 removed lib2to3, so importing it raises ModuleNotFoundError; use a maintained parser such as libcst or tree-sitter.",
    severity: "high",
    replacement: "libcst or tree-sitter",
    sources: [
      {
        title: "What's New in Python 3.13",
        url: "https://docs.python.org/3/whatsnew/3.13.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.13.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "What's New in Python 3.9",
        url: "https://docs.python.org/3/whatsnew/3.9.html",
        accessedAt: "2026-10-30",
        archiveUrl: "https://web.archive.org/web/20261030000000/https://docs.python.org/3/whatsnew/3.9.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-10-30",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    usage: [{ kind: "import", language: "python", module: "lib2to3" }],
    migration: {
      constraints: [
        "Keep the behavior of the code unchanged; check the replacement's argument and return-value differences.",
      ],
      steps: [
        {
          id: "replace-import",
          title: "Replace the lib2to3 import",
          instructions: "Replace each reported import of lib2to3 with libcst or tree-sitter.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
  },
  {
    id: "python.symbol.unittest.removed-aliases",
    ecosystem: "python",
    purl: "pkg:generic/python",
    vers: "vers:pypi/>=3.12",
    event: "removed",
    title: "The deprecated unittest aliases have been removed",
    summary:
      "Python 3.12 removed the long-deprecated unittest.TestCase aliases, such as assertEquals() and failUnless(), and assertDictContainsSubset(), so using them raises AttributeError.",
    severity: "high",
    replacement:
      "The current TestCase methods: assertEqual(), assertNotEqual(), assertTrue(), assertFalse(), assertAlmostEqual(), assertNotAlmostEqual(), assertRegex(), assertNotRegex(), and assertRaises(); assertDictContainsSubset() has none",
    sources: [
      {
        title: "What's New in Python 3.12",
        url: "https://docs.python.org/3/whatsnew/3.12.html",
        accessedAt: "2026-11-02",
        archiveUrl: "https://web.archive.org/web/20261102000000/https://docs.python.org/3/whatsnew/3.12.html",
        archivedAt: "2026-11-02",
      },
    ],
    provenance: {
      observedAt: "2026-11-02",
      reviewedAt: "2026-11-02",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Keep the behavior of the test unchanged; each alias calls the method its replacement names.",
        "assertDictContainsSubset() has no replacement, so its assertion must be rewritten by hand.",
      ],
      steps: [
        {
          id: "replace-symbol",
          title: "Replace the alias",
          instructions:
            "Replace each reported alias with the current TestCase method that What's New in Python 3.12 names; rewrite an assertDictContainsSubset() call by hand, because it has no replacement.",
          targets: "usages",
        },
      ],
      verification: [
        {
          command: "python -W error::DeprecationWarning -m pytest",
          purpose: "Run the tests with deprecation warnings treated as errors when pytest is used.",
        },
      ],
    },
    usage: [
      {
        kind: "symbol",
        language: "python",
        module: "unittest",
        symbol: "assertEquals",
        shape: "method",
        replacement: "assertEqual",
      },
      {
        kind: "symbol",
        language: "python",
        module: "unittest",
        symbol: "assertNotEquals",
        shape: "method",
        replacement: "assertNotEqual",
      },
      {
        kind: "symbol",
        language: "python",
        module: "unittest",
        symbol: "assert_",
        shape: "method",
        replacement: "assertTrue",
      },
      {
        kind: "symbol",
        language: "python",
        module: "unittest",
        symbol: "failUnless",
        shape: "method",
        replacement: "assertTrue",
      },
      {
        kind: "symbol",
        language: "python",
        module: "unittest",
        symbol: "failIf",
        shape: "method",
        replacement: "assertFalse",
      },
      {
        kind: "symbol",
        language: "python",
        module: "unittest",
        symbol: "failUnlessEqual",
        shape: "method",
        replacement: "assertEqual",
      },
      {
        kind: "symbol",
        language: "python",
        module: "unittest",
        symbol: "failIfEqual",
        shape: "method",
        replacement: "assertNotEqual",
      },
      {
        kind: "symbol",
        language: "python",
        module: "unittest",
        symbol: "assertAlmostEquals",
        shape: "method",
        replacement: "assertAlmostEqual",
      },
      {
        kind: "symbol",
        language: "python",
        module: "unittest",
        symbol: "assertNotAlmostEquals",
        shape: "method",
        replacement: "assertNotAlmostEqual",
      },
      {
        kind: "symbol",
        language: "python",
        module: "unittest",
        symbol: "failUnlessAlmostEqual",
        shape: "method",
        replacement: "assertAlmostEqual",
      },
      {
        kind: "symbol",
        language: "python",
        module: "unittest",
        symbol: "failIfAlmostEqual",
        shape: "method",
        replacement: "assertNotAlmostEqual",
      },
      {
        kind: "symbol",
        language: "python",
        module: "unittest",
        symbol: "failUnlessRaises",
        shape: "method",
        replacement: "assertRaises",
      },
      {
        kind: "symbol",
        language: "python",
        module: "unittest",
        symbol: "assertRegexpMatches",
        shape: "method",
        replacement: "assertRegex",
      },
      {
        kind: "symbol",
        language: "python",
        module: "unittest",
        symbol: "assertNotRegexpMatches",
        shape: "method",
        replacement: "assertNotRegex",
      },
      {
        kind: "symbol",
        language: "python",
        module: "unittest",
        symbol: "assertRaisesRegexp",
        shape: "method",
        replacement: "assertRaisesRegex",
      },
      { kind: "symbol", language: "python", module: "unittest", symbol: "assertDictContainsSubset", shape: "method" },
    ],
  },
] as const;

export const data: RegistryV2 = {
  schemaVersion: "ebb.registry.v2",
  ecosystem: "python",

  rules: [...rules],
};

export default rules;
