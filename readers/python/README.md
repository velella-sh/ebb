# Ebb Python reader

`velella_ebb` reads Ebb lifecycle registries, data bundles, and maintainer declarations. It uses the Python 3.11+ standard library at runtime. It reads data when you supply a file path or URL.

Install a wheel you built from this checkout.

```sh
python -m build readers/python
python -m pip install readers/python/dist/*.whl
```

From the repository root, evaluate a local registry.

```python
from velella_ebb import load

reader = load("registry/npm.json")
result = reader.check("pkg:npm/next", "12.3.4")
print(result.status, result.event, result.deadline)
for rule in result.matched_rules:
    print(rule["id"], rule["sources"])
```

Coverage is `affected`, `no-match` for a known component outside all matching ranges, or `unknown` when no component evidence was found. An applicable rule with an unparseable version gives `invalid-version`. Catch `UnsupportedScheme` when checking components outside SemVer, npm and PEP 440 (`pypi` and `pep440`). For a historical result, pass `as_of="2026-03-01"`.

The reader uses canonical PURL type, namespace and name. The shared upstream PURL vectors cover generic, GitHub, Go, npm and PyPI identities. Use `Reader(rules, aliases=...)` for a reviewed mapping from the stored PURL to its canonical alias. Optional predictions go in `Reader(rules, predictions=...)`. The result exposes predictions with their bounds and confidence.

For signed Ebb data releases, follow the [Sigstore verification commands](https://velella.sh/ebb/spec/1.0/distribution/#verify-a-published-ebb-bundle). Run `cosign verify-blob` against the exact bundle with the expected release-workflow identity and OIDC issuer. Pass the verified transport SHA-256 to `load(path, expected_sha256=...)`. The reader verifies each file's canonical SHA-256 and length, the manifest's content digest, and the optional exact-byte checksum. Supply a local path or trusted HTTP(S) URL.

Use `read_declaration(project_directory)` to read `lifecycle.json` and the Python manifest, or pass `format_="npm"` for an npm project. `project_declaration(declaration, evidence)` converts reviewed milestones to rules and CLE events. It retains an existing CLE URL for the caller to verify.

Run the shared suite from the repository root after installing the wheel and building Ebb's CLI.

```sh
python -m unittest discover -s readers/python/tests
node dist/src/cli.js conformance consumer \
  --schemes semver,npm,pep440,pypi \
  --profiles historical-projection,ebb.prediction.v1,purl-aliases \
  -- python readers/python/conformance_adapter.py
node dist/src/cli.js conformance consumer \
  --vectors conformance/vectors/declaration.json --profiles maintainer-declaration \
  -- python readers/python/conformance_adapter.py
```

## Publishing the reader

For the first release, a maintainer registers a [pending Trusted Publisher](https://docs.pypi.org/trusted-publishers/creating-a-project-through-oidc/) in their PyPI account using the following settings.

| Field | Value |
| --- | --- |
| PyPI project name | `velella-ebb` |
| GitHub owner | `velella-sh` |
| Repository name | `ebb` |
| Workflow filename | `py-reader.yml` |
| GitHub environment | `pypi` |

The [Python reader workflow](https://github.com/velella-sh/ebb/actions/workflows/py-reader.yml) publishes the tested wheel and source distribution with attestations when a `readers/python/v<version>` tag matches both distribution filenames. Its verification job compares the downloaded PyPI wheel byte-for-byte with the tested wheel, verifies both attestations against the repository identity, and reruns the shared conformance suites from the published wheel in a fresh virtual environment.

After publication, verify the released wheel locally from a virtual environment. Set `version` to the version shown in the release run.

```sh
version=0.1.0
wheel_dir=$(mktemp -d)
python -m pip install pypi-attestations==0.0.32
python -m pip download --only-binary=:all: --no-deps --dest "$wheel_dir" "velella-ebb==$version"
python -m pypi_attestations verify pypi --repository https://github.com/velella-sh/ebb "$wheel_dir/velella_ebb-$version-py3-none-any.whl"
```
