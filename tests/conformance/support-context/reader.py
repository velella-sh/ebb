import json
import os
import sys

here = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, "positive.json"), encoding="utf-8") as handle:
    document = json.load(handle)
with open(os.path.join(here, "expected.json"), encoding="utf-8") as handle:
    expected = json.load(handle)

for field in ("schemaVersion", "query", "snapshot"):
    if document[field] != expected[field]:
        raise SystemExit(f"support-context Python reader mismatch: {field}")
if len(document["layers"]) != expected["layerCount"]:
    raise SystemExit("support-context Python reader layer count mismatch")
if document["query"]["context"]["entitlement"] != expected["contextEntitlement"]:
    raise SystemExit("support-context Python reader entitlement mismatch")
fix_count = 0
advisory_id = None
for layer in document["layers"]:
    for field in expected["layerFields"]:
        if field not in layer:
            raise SystemExit(f"missing layer field: {field}")
    if layer["status"] != expected["layers"][layer["layer"]]:
        raise SystemExit(
            f"support-context Python reader layer mismatch: {layer['layer']}"
        )
    fixes = layer.get("fixes", [])
    if fixes:
        fix_count += len(fixes)
        advisory_id = fixes[0]["advisory"]["id"]
if fix_count != expected["fixCount"]:
    raise SystemExit("support-context Python reader fix count mismatch")
if expected["fixCount"] > 0 and advisory_id != expected["advisoryId"]:
    raise SystemExit("support-context Python reader advisory mismatch")
print("ok support-context python")
