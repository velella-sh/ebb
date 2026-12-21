import json
import os
import sys

here = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, "positive.json"), encoding="utf-8") as handle:
    document = json.load(handle)
with open(os.path.join(here, "expected.json"), encoding="utf-8") as handle:
    expected = json.load(handle)

for field in (
    "schemaVersion",
    "status",
    "reason",
    "sourceIds",
    "supporting",
    "opposing",
    "query",
):
    if document[field] != expected[field]:
        raise SystemExit(f"evidence-resolution Python reader mismatch: {field}")
for group, count in (
    ("accepted", expected["acceptedCount"]),
    ("rejected", expected["rejectedCount"]),
    ("unresolved", expected["unresolvedCount"]),
):
    if len(document[group]) != count:
        raise SystemExit(f"evidence-resolution Python reader count mismatch: {group}")
for group in ("accepted", "rejected", "unresolved"):
    for decision in document[group]:
        for field in expected["decisionFields"]:
            if field not in decision:
                raise SystemExit(f"missing decision field: {field}")
print("ok evidence-resolution python")
