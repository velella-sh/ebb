import json
import unittest
from dataclasses import asdict
from pathlib import Path

from velella_ebb import Purl, parse_purl, purl_identity

FIXTURES = Path(__file__).resolve().parents[3] / "tests" / "purl" / "fixtures"


class PackageUrlTests(unittest.TestCase):
    def test_upstream_vectors(self):
        files = [FIXTURES / "spec" / "specification-test.json"]
        for type_ in ("generic", "github", "golang", "npm", "pypi"):
            files.append(FIXTURES / "types" / f"{type_}-test.json")
        for file in files:
            for vector in json.loads(file.read_text())["tests"]:
                with self.subTest(file=file.name, vector=vector["description"]):
                    value = vector["input"]
                    action = vector["test_type"]
                    with (
                        self.assertRaises(ValueError)
                        if vector["expected_failure"]
                        else self.subTest()
                    ):
                        if action == "build":
                            result = str(Purl(**value))
                        else:
                            parsed = parse_purl(value)
                            result = (
                                asdict(parsed) if action == "parse" else str(parsed)
                            )
                        self.assertEqual(result, vector["expected_output"])

    def test_canonical_identity(self):
        self.assertEqual(
            purl_identity("pkg:npm/%40SCOPE/EXAMPLE@1.2.3?arch=amd64#lib"),
            "pkg:npm/%40scope/example",
        )
        self.assertEqual(
            purl_identity("pkg:pypi/Example_.-tool"), "pkg:pypi/example-tool"
        )
