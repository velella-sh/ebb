import json, os, sys

here = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, "positive.json"), encoding="utf-8") as handle:
    doc = json.load(handle)
with open(os.path.join(here, "expected.json"), encoding="utf-8") as handle:
    exp = json.load(handle)
for field in ("schemaVersion", "status", "reason"):
    if doc[field] != exp[field]:
        raise SystemExit(f"gpu-compatibility Python reader mismatch: {field}")
if doc["requirement"]["cuda"] != exp["requiredCuda"]:
    raise SystemExit("required CUDA mismatch")
if doc["driver"]["minimum"] != exp["driverMinimum"]:
    raise SystemExit("driver minimum mismatch")
if [entry["source"]["url"] for entry in doc["evidence"]] != exp["sourceUrls"]:
    raise SystemExit("source mismatch")
print("ok gpu-compatibility python")
