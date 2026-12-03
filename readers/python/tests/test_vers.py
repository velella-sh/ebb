import json
import unittest
from pathlib import Path

from velella_ebb import InvalidVersion, UnsupportedScheme, vers_contains

FIXTURES = Path(__file__).resolve().parents[3] / "tests" / "vers" / "fixtures"


class VersionRangeTests(unittest.TestCase):
    def test_upstream_containment(self):
        for scheme in ("npm", "pypi"):
            file = FIXTURES / f"{scheme}_range_containment_test.json"
            for vector in json.loads(file.read_text())["tests"]:
                with self.subTest(vector=vector["description"]):
                    data = vector["input"]
                    self.assertEqual(
                        vers_contains(data["vers"], data["version"]),
                        vector["expected_output"],
                    )

    def test_semver_order_and_boundaries(self):
        self.assertTrue(vers_contains("vers:semver/>=1.0.0-rc.2|<1.0.0", "1.0.0-rc.10"))
        self.assertFalse(
            vers_contains("vers:semver/>=1.0.0-rc.2|<1.0.0", "1.0.0+build")
        )
        self.assertTrue(vers_contains("vers:semver/1.0.0", "v1.0.0+build"))
        self.assertFalse(vers_contains("vers:npm/<1.0.0|>=2.0.0", "1.5.0"))
        self.assertFalse(vers_contains("vers:npm/>=1.0.0|!=1.1.0|<2.0.0", "1.1.0"))

    def test_pep440_order(self):
        self.assertTrue(vers_contains("vers:pep440/>=1.0.dev1|<1.0a0", "1.0.dev2"))
        self.assertTrue(vers_contains("vers:pypi/>=1.0|<1.0.post1", "1.0+linux.2"))
        self.assertTrue(vers_contains("vers:pypi/1.0.post1", "v1.0-1"))
        self.assertTrue(vers_contains("vers:pypi/1.0", "1.0.0"))
        self.assertTrue(vers_contains("vers:pep440/>=1.0|<1%212.0", "1!1.0"))
        self.assertTrue(vers_contains("vers:pypi/>1.0+linux|<1.0+3", "1.0+2"))

    def test_invalid_is_distinct_from_unsupported(self):
        for expression, version in (
            ("vers:npm/*", "bad"),
            ("vers:semver/*", "1.0.0-01"),
        ):
            with self.assertRaises(InvalidVersion):
                vers_contains(expression, version)
        with self.assertRaises(UnsupportedScheme):
            vers_contains("vers:golang/*", "1.0.0")
        with self.assertRaises(ValueError):
            vers_contains("vers:semver/>=1.0.0|<=1.0.0", "1.0.0")
