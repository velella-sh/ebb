import json, os, sys

here = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, "positive.json"), encoding="utf-8") as f:
    doc = json.load(f)
with open(os.path.join(here, "expected.json"), encoding="utf-8") as f:
    exp = json.load(f)
for field in ("schemaVersion", "status", "reason", "acceptedRowIds", "rejectedRowIds"):
    if doc[field] != exp[field]:
        raise SystemExit(f"kubernetes-compatibility Python reader mismatch: {field}")
if len(doc["candidates"]) != exp["candidateCount"]:
    raise SystemExit("candidate count mismatch")
if [c["status"] for c in doc["candidates"][0]["constraints"]] != exp[
    "constraintStatuses"
]:
    raise SystemExit("constraint status mismatch")
if [i["status"] for i in doc["intersections"]] != exp["intersectionStatuses"]:
    raise SystemExit("intersection status mismatch")
if doc["apiServerSkew"]["status"] != exp["skewStatus"]:
    raise SystemExit("skew status mismatch")
if doc["candidates"][0]["source"]["url"] != exp["sourceUrl"]:
    raise SystemExit("source mismatch")
print("ok kubernetes-compatibility python")
