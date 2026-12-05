"""Produce the checked-in conformance vectors using Python's standard library."""

import hashlib
import json
from copy import deepcopy
from pathlib import Path


def ordered(value):
    if isinstance(value, dict):
        return {key: ordered(value[key]) for key in sorted(value, key=lambda x: x.encode("utf-16-be"))}
    if isinstance(value, list):
        return [ordered(item) for item in value]
    return value


def digest(data):
    return hashlib.sha256(data).hexdigest()


def entry(path, document, **properties):
    data = json.dumps(ordered(document), ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return {"path": path, **properties, "sha256": digest(data), "bytes": len(data)}


REGISTRY = "registry/npm.json"
INDEX = "registry/source-sha256.json"
V1 = "ebb.data-bundle.v1"
V2 = "ebb.data-bundle.v2"
ISSUER = "https://token.actions.githubusercontent.com"
RELEASE_IDENTITY = r"^https://github\.com/velella-sh/ebb/\.github/workflows/release\.yml@refs/tags/v0\.2\.1$"


def bundle(index=False):
    registry = {"schemaVersion": "ebb.registry.v2", "ecosystem": "npm", "rules": []}
    files = {REGISTRY: registry}
    entries = [entry(REGISTRY, registry, kind="registry", ecosystem="npm", rules=0)]
    if index:
        # U+10000 sorts before U+E000 by UTF-16 code unit, opposite to Unicode code point order.
        contents = {"nested": {"\ue000": ["é", "雪"], "\U00010000": ["𝄞", -1, 0]}}
        files[INDEX] = contents
        entries.insert(0, entry(INDEX, contents, kind="sha-map"))
    lines = "".join(f"{item['path']} {item['sha256']}\n" for item in sorted(entries, key=lambda item: item["path"]))
    return {
        "manifest": {
            "schemaVersion": V2,
            "sequence": 3,
            "version": "2026.12.04",
            "createdAt": "2026-12-04T00:00:00Z",
            "minimumEbbVersion": "0.2.1",
            "contentDigest": "sha256:" + digest(lines.encode()),
            "ecosystem": "npm",
            "files": entries,
        },
        "files": files,
    }


def vector(id_, operation, clause, inputs, verdict, reason, **result):
    return {
        "id": id_,
        "spec": [f"ELF-DIST-{clause}"],
        "profiles": ["signed-distribution"],
        "operation": operation,
        "input": inputs,
        "expected": {"decision": verdict, "reason": reason, **result},
    }


def bundle_vectors():
    def case(name, reason="verified", edit=None, clause="03", index=False):
        data = bundle(index)
        if edit is not None:
            edit(data)
        return vector(
            f"bundle-{name}", "verify-bundle", clause, {"bundle": data, "readerVersion": "0.2.2"},
            "accept" if reason == "verified" else "reject", reason,
        )

    def wrong_digest(data):
        data["manifest"]["files"][0]["sha256"] = "0" * 64
        line = f"{REGISTRY} {'0' * 64}\n"
        data["manifest"]["contentDigest"] = "sha256:" + digest(line.encode())

    return [
        case("valid"),
        case("missing-file", "file-set", lambda data: data["files"].pop(REGISTRY)),
        case("extra-file", "file-set", lambda data: data["files"].update({"registry/extra.json": {}})),
        case("wrong-size", "file-size", lambda data: data["manifest"]["files"][0].update(bytes=1)),
        case("wrong-file-digest", "file-digest", wrong_digest),
        case("wrong-content-digest", "content-digest", lambda data: data["manifest"].update(contentDigest="sha256:" + "0" * 64)),
        case("reordered-keys", edit=lambda data: data["files"].update({
            REGISTRY: dict(reversed(list(data["files"][REGISTRY].items()))),
        })),
        case("unicode-utf16-key-order", index=True),
        case("unsupported-format", "unsupported-format", lambda data: data["manifest"].update(schemaVersion="ebb.data-bundle.v9"), "02"),
        case("newer-reader-required", "minimum-version", lambda data: data["manifest"].update(minimumEbbVersion="99.0.0"), "02"),
    ]


def signature_vectors():
    signature = "release-log.jsonl.sigstore.json"

    def case(name, verdict, reason, artifact="release-log.jsonl", bundle_name=signature, **policy):
        inputs = {"artifact": artifact, "signature": bundle_name, "trustedRoot": "trusted_root.json"}
        if policy:
            inputs["policy"] = policy
        return vector(f"signature-{name}", "verify-signature", "04", inputs, verdict, reason)

    return [
        case("release-log", "accept", "verified"),
        case("tampered-log", "reject", "invalid-signature", artifact="release-log-tampered.jsonl"),
        case("wrong-workflow", "reject", "wrong-identity", issuer=ISSUER, identityPattern=RELEASE_IDENTITY),
        case("wrong-issuer", "reject", "wrong-issuer", issuer="https://issuer.example.invalid"),
        case("missing-bundle", "reject", "missing-signature", bundle_name=None),
    ]


def update_vectors():
    cache = {
        "schemaVersion": V2,
        "version": "2026.12.03",
        "createdAt": "2026-12-03T00:00:00Z",
        "sequence": 3,
        "contentDigest": "sha256:" + "3" * 64,
    }
    incoming = dict(cache, version="2026.12.04", createdAt="2026-12-04T00:00:00Z", sequence=4,
                    contentDigest="sha256:" + "4" * 64)

    def case(name, verdict, reason, **inputs):
        age = {"ageDays": 2} if reason == "offline-cache" else {}
        return vector(f"update-{name}", "update", "04",
                      {"cache": cache, "incoming": incoming, "state": "downloaded", **inputs}, verdict, reason, **age)

    return [
        case("newer", "accept", "new-release"),
        case("older-sequence", "reject", "rollback", incoming=dict(incoming, sequence=2)),
        case("older-created-at", "reject", "rollback", incoming=dict(incoming, createdAt="2026-12-02T00:00:00Z")),
        case("older-legacy-version", "reject", "rollback",
             cache={key: value for key, value in cache.items() if key != "sequence"} | {"schemaVersion": V1},
             incoming={key: value for key, value in incoming.items() if key != "sequence"}
             | {"schemaVersion": V1, "version": "2026.12.02"}),
        case("same-release", "keep", "same-release", incoming=deepcopy(cache)),
        case("unsupported-format", "reject", "unsupported-format", incoming=dict(incoming, schemaVersion="ebb.data-bundle.v9")),
        case("interrupted-download", "keep", "download-interrupted", incoming=None, state="interrupted"),
        case("offline", "keep", "offline-cache", incoming=None, state="offline", now="2026-12-05T05:30:00Z"),
        case("offline-no-cache", "reject", "cache-unavailable", cache=None, incoming=None, state="offline"),
    ]


output = Path(__file__).resolve().parents[2] / "conformance/vectors/distribution.json"
output.write_text(json.dumps(bundle_vectors() + signature_vectors() + update_vectors(), ensure_ascii=False, indent=2) + "\n")
