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
    for field in ("schemaVersion", "status", "complete"):
        if doc[field] != exp[field]:
            raise SystemExit(f"support-optimizer Python mismatch: {field}")
    if not doc["reason"].strip():
        raise SystemExit("support-optimizer Python reason is empty")
    if doc["query"]["asOf"] != exp["asOf"] or doc["query"]["minDays"] != exp["minDays"]:
        raise SystemExit("support-optimizer Python query mismatch")
    for field in exp["queryFields"]:
        if field not in doc["query"]:
            raise SystemExit(f"missing query field {field}")
    if doc["best"] is None:
        raise SystemExit("support-optimizer Python best is missing")
    for field in exp["bestFields"]:
        if field not in doc["best"]:
            raise SystemExit(f"missing best field {field}")
    for item in doc["ranked"]:
        for field in exp["tupleFields"]:
            if field not in item:
                raise SystemExit(f"missing tuple field {field}")
    if len(doc["ranked"]) != exp["rankedCount"]:
        raise SystemExit("support-optimizer Python ranked count mismatch")
    if [item["guaranteedDays"] for item in doc["ranked"]] != exp["rankedDays"]:
        raise SystemExit("support-optimizer Python ranked days mismatch")
    if (
        doc["best"]["identity"] != exp["bestIdentity"]
        or doc["best"]["guaranteedDays"] != exp["bestDays"]
    ):
        raise SystemExit("support-optimizer Python best summary mismatch")
    if (
        doc["best"]["window"]["start"] != exp["windowStart"]
        or doc["best"]["window"]["end"] != exp["windowEnd"]
    ):
        raise SystemExit("support-optimizer Python best window mismatch")
    limiting = doc["best"]["limitingComponent"]
    if (
        limiting["purl"] != exp["limitingPurl"]
        or limiting["version"] != exp["limitingVersion"]
        or limiting["end"] != exp["limitingEnd"]
    ):
        raise SystemExit("support-optimizer Python limiting component mismatch")
    if [entry["reason"] for entry in doc["unknown"]] != exp["unknownReasons"]:
        raise SystemExit("support-optimizer Python unknown reasons mismatch")
    if not doc["unknown"] or doc["unknown"][0]["version"] != exp["unknownVersion"]:
        raise SystemExit("support-optimizer Python unknown version mismatch")
    if len(doc["conflicts"]) != exp["conflictCount"]:
        raise SystemExit("support-optimizer Python conflict count mismatch")
    if doc["visitedStates"] != exp["visitedStates"]:
        raise SystemExit("support-optimizer Python visited states mismatch")
    print("ok support-optimizer python")


main()
