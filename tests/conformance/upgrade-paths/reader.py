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
    for field in ("schemaVersion", "status", "complete", "visitedStates"):
        if doc[field] != exp[field]:
            raise SystemExit(f"upgrade-paths Python mismatch: {field}")
    if doc["query"]["asOf"] != exp["asOf"]:
        raise SystemExit("upgrade-paths Python query mismatch")
    path = doc["paths"][0]
    if path["stepCount"] != exp["stepCount"]:
        raise SystemExit("upgrade-paths Python step count mismatch")
    changes = [
        f'{c["purl"]}@{c["from"]}>{c["to"]}'
        for step in path["steps"]
        for c in step["changes"]
    ]
    if changes != exp["changes"]:
        raise SystemExit("upgrade-paths Python changes mismatch")
    if [item["reason"] for item in doc["blockers"]] != exp["blockerReasons"]:
        raise SystemExit("upgrade-paths Python blockers mismatch")
    print("ok upgrade-paths python")


main()
