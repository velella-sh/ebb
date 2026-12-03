"""Run the line-delimited Ebb consumer protocol using the installed reader."""

import json
import sys

from velella_ebb import (
    DeclarationError,
    Reader,
    project_declaration,
    resolve_declaration,
)


def answer(request: dict) -> dict:
    if "declaration" in request:
        source = request["declaration"]
        try:
            declaration = resolve_declaration(
                source["format"],
                source["document"],
                root=source.get("root"),
                read_reference=source.get("files", {}).get,
            )
            if declaration is None:
                return {"status": "absent"}
            if "evidence" in source or "cle" in declaration:
                rules, cle = project_declaration(
                    declaration,
                    source.get("evidence"),
                    vendor_rules=source.get("vendorRules", ()),
                )
                return {"status": "valid", "rules": rules, "cle": cle}
            return {"status": "valid"}
        except DeclarationError as error:
            return {"status": "invalid", "error": error.requirement}

    query = request["query"]
    reader = Reader(
        request["rules"],
        aliases={
            alias["purl"]: alias["canonical"] for alias in request.get("aliases", ())
        },
        predictions=request.get("predictions", ()),
    )
    result = reader.check(
        query["purl"],
        query["version"],
        query["asOf"],
        historical=query.get("historical", False),
    )
    response = {
        "status": result.status,
        "event": result.event,
        "deadline": result.deadline,
        "matchedRuleIds": [rule["id"] for rule in result.matched_rules],
    }
    if "predictions" in request:
        response["prediction"] = result.prediction
    if result.matched_via:
        response["matchedVia"] = result.matched_via
    return response


if __name__ == "__main__":
    for line in sys.stdin:
        print(json.dumps(answer(json.loads(line))), flush=True)
