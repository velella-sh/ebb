import json
import os
import sys


def main():
    here = (
        sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.abspath(__file__))
    )
    with open(os.path.join(here, "positive.json"), encoding="utf-8") as handle:
        doc = json.load(handle)
    with open(os.path.join(here, "expected.json"), encoding="utf-8") as handle:
        exp = json.load(handle)
    for field in ("schemaVersion", "effect", "interaction", "reasons"):
        if doc[field] != exp[field]:
            raise SystemExit(f"decision-diff Python mismatch: {field}")
    if doc["query"]["purl"] != exp["purl"]:
        raise SystemExit("decision-diff Python query mismatch")
    rows = [
        f'{name} {e["outcome"]} {e["deadline"]}'
        for name, e in doc["evaluations"].items()
    ]
    if rows != exp["evaluations"]:
        raise SystemExit("decision-diff Python evaluations mismatch")
    print("ok decision-diff python")


main()
