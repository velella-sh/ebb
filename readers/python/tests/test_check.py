import json
import unittest
from pathlib import Path

from velella_ebb import Reader, UnsupportedScheme

VECTORS = Path(__file__).resolve().parents[3] / "conformance" / "vectors"


class CheckTests(unittest.TestCase):
    def test_coverage_and_evidence(self):
        vector = json.loads((VECTORS / "matching.json").read_text())[0]
        rule = vector["rules"][0]
        reader = Reader([rule])
        purl = vector["query"]["purl"]
        result = reader.check(purl, "1.5.0")
        self.assertEqual(result.status, "affected")
        self.assertEqual(result.matched_rules[0]["sources"], rule["sources"])
        self.assertEqual(reader.check(purl, "2.0.0").status, "no-match")
        self.assertEqual(reader.check("pkg:npm/missing", "2.0.0").status, "unknown")
        self.assertEqual(reader.check(purl, "invalid").status, "invalid-version")

    def test_unsupported_scheme(self):
        with self.assertRaises(UnsupportedScheme):
            Reader([{"purl": "pkg:generic/go", "vers": "vers:golang/*"}]).check(
                "pkg:generic/go",
                "1.26.0",
            )

    def test_prediction_includes_bounds_without_changing_coverage(self):
        vector = json.loads((VECTORS / "predictions.json").read_text())[-1]
        reader = Reader(vector["rules"], predictions=vector["predictions"])
        query = vector["query"]
        result = reader.check(query["purl"], query["version"])
        self.assertEqual(result.status, "no-match")
        self.assertEqual(result.prediction, vector["expected"]["prediction"])
