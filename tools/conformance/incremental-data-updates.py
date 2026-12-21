#!/usr/bin/env python3
"""Standalone validator and vector generator for ebb.data-delta.v1.

Uses only the Python standard library. Run without arguments to validate the
committed vectors; pass --write to regenerate them.
"""

from __future__ import annotations

import base64
import copy
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
VECTORS = ROOT / "conformance" / "vectors" / "incremental-data-updates.json"
SHA = re.compile(r"^[a-f0-9]{64}$")
VERSION = re.compile(r"^\d{4}\.\d{2}\.\d{2}(?:\.\d+)?(?:-[a-zA-Z0-9.]+)?$")
UTC = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")
SEMVER = re.compile(r"^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$")
DIGEST = re.compile(r"^sha256:[a-f0-9]{64}$")
B64 = re.compile(r"^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$")
MAX_OPS = 100000
MAX_BYTES = 20 * 1024 * 1024
MAX_MEMORY = 32 * 1024 * 1024


def fail(reason: str):
    raise ValueError(reason)


def integer(value, minimum, name):
    if isinstance(value, bool) or not isinstance(value, int) or value < minimum:
        fail("invalid " + name)


def identity(item, label, target=False):
    expected = {"version", "sequence", "createdAt", "contentDigest", "bytes", "sha256"}
    if target:
        expected |= {"minimumEbbVersion", "signature"}
    if not isinstance(item, dict) or set(item) != expected:
        fail("invalid " + label + " identity")
    if not isinstance(item["version"], str) or not VERSION.match(item["version"]):
        fail("invalid " + label + " version")
    integer(item["sequence"], 1, label + " sequence")
    if not isinstance(item["createdAt"], str) or not UTC.match(item["createdAt"]):
        fail("invalid " + label + " createdAt")
    if not isinstance(item["contentDigest"], str) or not DIGEST.match(
        item["contentDigest"]
    ):
        fail("invalid " + label + " contentDigest")
    integer(item["bytes"], 0, label + " bytes")
    if item["bytes"] > MAX_BYTES:
        fail(label + " bytes exceed limit")
    if not isinstance(item["sha256"], str) or not SHA.match(item["sha256"]):
        fail("invalid " + label + " sha256")
    if target:
        if not isinstance(item["minimumEbbVersion"], str) or not SEMVER.match(
            item["minimumEbbVersion"]
        ):
            fail("invalid minimumEbbVersion")
        signature = item["signature"]
        if not isinstance(signature, dict) or set(signature) != {"name", "sha256"}:
            fail("invalid signature reference")
        if not isinstance(signature["name"], str) or not signature["name"]:
            fail("invalid signature name")
        if not isinstance(signature["sha256"], str) or not SHA.match(
            signature["sha256"]
        ):
            fail("invalid signature sha256")


def validate(delta, base: bytes, signature: bytes):
    if not isinstance(delta, dict) or set(delta) != {"manifest", "operations"}:
        fail("invalid delta object")
    manifest = delta["manifest"]
    if not isinstance(manifest, dict) or set(manifest) != {
        "schemaVersion",
        "base",
        "target",
        "operationCount",
        "copyBytes",
        "insertBytes",
    }:
        fail("invalid manifest object")
    if manifest["schemaVersion"] != "ebb.data-delta.v1":
        fail("unsupported schema")
    identity(manifest["base"], "base")
    identity(manifest["target"], "target", target=True)
    integer(manifest["operationCount"], 0, "operationCount")
    if manifest["operationCount"] > MAX_OPS:
        fail("operation limit")
    for key in ("copyBytes", "insertBytes"):
        integer(manifest[key], 0, key)
        if manifest[key] > MAX_BYTES:
            fail("byte limit")
    target = manifest["target"]
    if manifest["copyBytes"] + manifest["insertBytes"] != target["bytes"]:
        fail("byte counters")
    if max(len(base), manifest["base"]["bytes"]) + target["bytes"] > MAX_MEMORY:
        fail("memory budget")
    operations = delta["operations"]
    if (
        not isinstance(operations, list)
        or len(operations) != manifest["operationCount"]
    ):
        fail("operation count")
    if (
        hashlib.sha256(base).hexdigest() != manifest["base"]["sha256"]
        or len(base) != manifest["base"]["bytes"]
    ):
        fail("base identity")
    try:
        parsed_base = json.loads(base.decode("utf-8"))
        base_manifest = parsed_base["manifest"]
    except Exception:
        fail("base bundle")
    for key in ("version", "sequence", "createdAt", "contentDigest"):
        if base_manifest.get(key) != manifest["base"][key]:
            fail("base identity")
    offset = 0
    copy_bytes = 0
    insert_bytes = 0
    prepared = []
    for operation in operations:
        if not isinstance(operation, dict):
            fail("operation")
        if operation.get("op") == "copy":
            if set(operation) != {"op", "from", "to", "at"}:
                fail("operation")
            integer(operation["at"], 0, "at")
            integer(operation["from"], 0, "from")
            integer(operation["to"], 1, "to")
            if operation["at"] != offset or operation["to"] <= operation["from"]:
                fail("copy offset")
            if (
                operation["to"] > len(base)
                or offset + operation["to"] - operation["from"] > target["bytes"]
            ):
                fail("copy range")
            length = operation["to"] - operation["from"]
            copy_bytes += length
            offset += length
            prepared.append(("copy", operation["from"], operation["to"]))
        elif operation.get("op") == "insert":
            if set(operation) != {"op", "at", "data"}:
                fail("operation")
            integer(operation["at"], 0, "at")
            data = operation["data"]
            if not isinstance(data, str) or not data or not B64.match(data):
                fail("bad base64")
            try:
                decoded = base64.b64decode(data, validate=True)
            except Exception:
                fail("bad base64")
            if base64.b64encode(decoded).decode("ascii") != data:
                fail("non-canonical base64")
            if operation["at"] != offset or offset + len(decoded) > target["bytes"]:
                fail("insert range")
            insert_bytes += len(decoded)
            offset += len(decoded)
            prepared.append(("insert", decoded))
        else:
            fail("unknown operation")
    if (
        offset != target["bytes"]
        or copy_bytes != manifest["copyBytes"]
        or insert_bytes != manifest["insertBytes"]
    ):
        fail("output size")
    out = bytearray()
    for item in prepared:
        if item[0] == "copy":
            out.extend(base[item[1] : item[2]])
        else:
            out.extend(item[1])
    if (
        len(out) != target["bytes"]
        or hashlib.sha256(out).hexdigest() != target["sha256"]
    ):
        fail("target digest")
    try:
        target_manifest = json.loads(out.decode("utf-8"))["manifest"]
    except Exception:
        fail("target bundle")
    for key in (
        "version",
        "sequence",
        "createdAt",
        "contentDigest",
        "minimumEbbVersion",
    ):
        if target_manifest.get(key) != target[key]:
            fail("target identity")
    if (
        not signature
        or hashlib.sha256(signature).hexdigest() != target["signature"]["sha256"]
    ):
        fail("signature mismatch")
    return True


def build_bundle(version, sequence, created_at, digest_char, minimum, padding, variant):
    manifest = {
        "schemaVersion": "ebb.data-bundle.v2",
        "sequence": sequence,
        "version": version,
        "createdAt": created_at,
        "minimumEbbVersion": minimum,
        "contentDigest": "sha256:" + digest_char * 64,
        "files": [
            {
                "path": "registry/npm.json",
                "kind": "registry",
                "ecosystem": "npm",
                "rules": 1,
                "sha256": "a" * 64,
                "bytes": 64,
            }
        ],
    }
    files = {
        "registry/npm.json": {
            "schemaVersion": "ebb.registry.v2",
            "ecosystem": "npm",
            "rules": [{"id": "example.", "variant": variant, "padding": padding}],
        }
    }
    return (
        json.dumps(
            {"manifest": manifest, "files": files},
            sort_keys=True,
            separators=(",", ":"),
        )
        + "\n"
    ).encode()


def make_vectors():
    padding = "shared-padding-" * 40
    base = build_bundle(
        "2026.12.20", 1, "2026-12-20T00:00:00Z", "1", "0.2.10", padding, "base"
    )
    target = build_bundle(
        "2026.12.21", 2, "2026-12-21T00:00:00Z", "2", "0.2.10", padding, "target"
    )
    signature = b'{"mediaType":"application/vnd.dev.sigstore.bundle+json;version=0.3","synthetic":true}'
    signature_name = "ebb-data-2026.12.21.json.sigstore.json"
    pad = padding.encode()
    base_start = base.index(pad)
    target_start = target.index(pad)
    first = target[:target_start]
    last = target[target_start + len(pad) :]
    operations = []
    offset = 0
    if first:
        operations.append(
            {"op": "insert", "at": 0, "data": base64.b64encode(first).decode()}
        )
        offset += len(first)
    operations.append(
        {"op": "copy", "from": base_start, "to": base_start + len(pad), "at": offset}
    )
    offset += len(pad)
    if last:
        operations.append(
            {"op": "insert", "at": offset, "data": base64.b64encode(last).decode()}
        )
    insert_bytes = len(first) + len(last)
    base_manifest = json.loads(base)["manifest"]
    target_manifest = json.loads(target)["manifest"]
    delta = {
        "manifest": {
            "schemaVersion": "ebb.data-delta.v1",
            "base": {
                "version": base_manifest["version"],
                "sequence": base_manifest["sequence"],
                "createdAt": base_manifest["createdAt"],
                "contentDigest": base_manifest["contentDigest"],
                "bytes": len(base),
                "sha256": hashlib.sha256(base).hexdigest(),
            },
            "target": {
                "version": target_manifest["version"],
                "sequence": target_manifest["sequence"],
                "createdAt": target_manifest["createdAt"],
                "contentDigest": target_manifest["contentDigest"],
                "minimumEbbVersion": target_manifest["minimumEbbVersion"],
                "bytes": len(target),
                "sha256": hashlib.sha256(target).hexdigest(),
                "signature": {
                    "name": signature_name,
                    "sha256": hashlib.sha256(signature).hexdigest(),
                },
            },
            "operationCount": len(operations),
            "copyBytes": len(pad),
            "insertBytes": insert_bytes,
        },
        "operations": operations,
    }
    return base, target, signature, delta


def encode(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def write_vectors():
    base, target, signature, valid = make_vectors()
    cases = []

    def add(
        case_id,
        category,
        description,
        delta,
        expected,
        base_bytes=None,
        signature_bytes=None,
        specs=("ELF-INCR-01",),
    ):
        cases.append(
            {
                "id": case_id,
                "spec": list(specs),
                "category": category,
                "description": description,
                "input": {
                    "delta": delta,
                    "baseBase64": encode(base if base_bytes is None else base_bytes),
                    "signatureBase64": encode(
                        signature if signature_bytes is None else signature_bytes
                    ),
                },
                "expected": expected,
            }
        )

    add(
        "delta-valid-copy-insert",
        "positive",
        "Valid bounded copy plus insert reconstructs the exact target.",
        valid,
        {"valid": True, "targetSha256": hashlib.sha256(target).hexdigest()},
    )
    wrong = copy.deepcopy(valid)
    wrong["manifest"]["schemaVersion"] = "ebb.data-delta.v2"
    add(
        "delta-unknown-schema",
        "negative",
        "Unknown schema version is rejected.",
        wrong,
        {"valid": False, "reason": "unsupported schema"},
    )
    wrong = copy.deepcopy(valid)
    wrong["manifest"]["base"]["sha256"] = "0" * 64
    add(
        "delta-stale-base",
        "negative",
        "Changed base identity is rejected.",
        wrong,
        {"valid": False, "reason": "base identity"},
        specs=("ELF-INCR-03",),
    )
    wrong = copy.deepcopy(valid)
    wrong["operations"][1]["to"] = len(base) + 1
    add(
        "delta-copy-range",
        "negative",
        "Copy range past the base bundle is rejected.",
        wrong,
        {"valid": False, "reason": "copy range"},
        specs=("ELF-INCR-03",),
    )
    wrong = copy.deepcopy(valid)
    wrong["manifest"]["operationCount"] += 1
    add(
        "delta-operation-count",
        "negative",
        "Operation count mismatch is rejected before reconstruction.",
        wrong,
        {"valid": False, "reason": "operation count"},
        specs=("ELF-INCR-03",),
    )
    wrong = copy.deepcopy(valid)
    wrong["manifest"]["target"]["bytes"] += 1
    add(
        "delta-output-overflow",
        "negative",
        "Declared target size mismatch is rejected.",
        wrong,
        {"valid": False, "reason": "byte counters"},
        specs=("ELF-INCR-03",),
    )
    wrong = copy.deepcopy(valid)
    wrong["operations"][0]["data"] = "not base64!"
    add(
        "delta-corrupt-base64",
        "negative",
        "Corrupt base64 insert data is rejected.",
        wrong,
        {"valid": False, "reason": "bad base64"},
        specs=("ELF-INCR-03",),
    )
    wrong = copy.deepcopy(valid)
    wrong["manifest"]["target"]["sha256"] = "f" * 64
    add(
        "delta-target-digest",
        "negative",
        "Reconstructed bytes must match the target SHA-256.",
        wrong,
        {"valid": False, "reason": "target digest"},
        specs=("ELF-INCR-04",),
    )
    wrong = copy.deepcopy(valid)
    wrong["manifest"]["base"]["bytes"] = 17 * 1024 * 1024
    wrong["manifest"]["target"]["bytes"] = 17 * 1024 * 1024
    wrong["manifest"]["copyBytes"] = 17 * 1024 * 1024
    wrong["manifest"]["insertBytes"] = 0
    add(
        "delta-memory-budget",
        "negative",
        "Declared base plus target over the memory budget is rejected before allocation.",
        wrong,
        {"valid": False, "reason": "memory budget"},
        specs=("ELF-INCR-03",),
    )
    add(
        "delta-signature-reference-mismatch",
        "uncertain",
        "A valid recipe with an unexpected signature file is refused.",
        valid,
        {"valid": False, "reason": "signature mismatch"},
        signature_bytes=b"different-signature",
        specs=("ELF-INCR-04", "ELF-INCR-01"),
    )
    add(
        "delta-full-bundle-selection",
        "uncertain",
        "Absent delta falls back to the full verified bundle.",
        valid,
        {
            "valid": True,
            "selection": "full-bundle",
            "targetSha256": hashlib.sha256(target).hexdigest(),
        },
        specs=("ELF-INCR-02", "ELF-INCR-04"),
    )
    VECTORS.parent.mkdir(parents=True, exist_ok=True)
    VECTORS.write_text(json.dumps(cases, indent=2) + "\n")


def check_vectors():
    vectors = json.loads(VECTORS.read_text())
    for vector in vectors:
        case_input = vector["input"]
        delta = case_input["delta"]
        base = base64.b64decode(case_input["baseBase64"])
        signature = base64.b64decode(case_input["signatureBase64"])
        expected = vector["expected"]
        try:
            validate(delta, base, signature)
            valid, reason = True, None
        except ValueError as error:
            valid, reason = False, str(error)
        if valid != expected["valid"]:
            raise SystemExit(
                f"{vector['id']}: expected {expected}, got valid={valid} {reason}"
            )
        if not valid and reason != expected.get("reason"):
            raise SystemExit(
                f"{vector['id']}: expected reason {expected.get('reason')}, got {reason}"
            )
    print(f"validated {len(vectors)} incremental data update vectors")


if __name__ == "__main__":
    if "--write" in sys.argv:
        write_vectors()
    check_vectors()
