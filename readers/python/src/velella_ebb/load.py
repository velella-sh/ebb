"""Load lifecycle data from an explicit path or URL and verify bundle hashes."""

import hashlib
import json
import re
from datetime import datetime
from pathlib import Path
from typing import Any, BinaryIO
from urllib.parse import urlsplit
from urllib.request import urlopen

from .check import EVENTS, Reader, calendar_day
from .purl import purl_identity

_MAX_BYTES = 16 * 1024 * 1024
_FORMAT_V1 = "ebb.data-bundle.v1"
_FORMAT_V2 = "ebb.data-bundle.v2"
_REGISTRY = "ebb.registry.v2"
_SLUG = r"[a-z0-9][a-z0-9-]*"


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def _unique_pairs(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    object_ = dict(pairs)
    _require(len(object_) == len(pairs), "duplicate JSON object key")
    return object_


def _integer(raw: str) -> int:
    result = int(raw)
    _require(abs(result) <= 2**53 - 1, "JSON integer exceeds the safe range")
    return result


def _invalid_number(raw: str) -> None:
    raise ValueError(f"expected a JSON integer, got {raw!r}")


def _canonical(value: Any) -> bytes:
    def order(item: Any) -> Any:
        if isinstance(item, dict):
            return {
                key: order(item[key])
                for key in sorted(item, key=lambda key: key.encode("utf-16-be"))
            }
        if isinstance(item, list):
            return [order(child) for child in item]
        return item

    return json.dumps(order(value), ensure_ascii=False, separators=(",", ":")).encode(
        "utf-8"
    )


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _registry(document: Any, *, legacy_provenance: bool = False) -> list:
    _require(
        isinstance(document, dict) and document.get("schemaVersion") == _REGISTRY,
        "expected a v2 registry",
    )
    ecosystem = document.get("ecosystem")
    rules = document.get("rules")
    _require(
        isinstance(ecosystem, str) and bool(re.fullmatch(_SLUG, ecosystem)),
        "invalid registry ecosystem",
    )
    _require(isinstance(rules, list), "registry rules must be an array")
    freshness = document.get("freshness")
    if freshness is not None:
        _require(
            isinstance(freshness, dict)
            and type(freshness.get("maxReviewAgeDays")) is int
            and freshness["maxReviewAgeDays"] > 0,
            "invalid registry freshness",
        )
    ids = set()
    for rule in rules:
        _require(
            isinstance(rule, dict)
            and all(
                isinstance(rule.get(key), str) and rule[key]
                for key in (
                    "id",
                    "ecosystem",
                    "purl",
                    "vers",
                    "event",
                    "title",
                    "summary",
                    "severity",
                )
            ),
            "invalid registry rule",
        )
        _require(
            rule["ecosystem"] == ecosystem
            and rule["id"] not in ids
            and bool(re.fullmatch(r"[a-z0-9]+(?:[.-][a-z0-9]+)*", rule["id"])),
            "invalid or duplicate rule identity",
        )
        ids.add(rule["id"])
        _require(
            purl_identity(rule["purl"]) == rule["purl"]
            and bool(re.fullmatch(r"vers:[a-z][a-z0-9.+-]*/\S+", rule["vers"])),
            "invalid rule PURL or VERS",
        )
        _require(
            rule["event"] in EVENTS
            and rule["severity"] in {"info", "low", "medium", "high", "critical"},
            "invalid rule event or severity",
        )
        if "deadline" in rule:
            _require(isinstance(rule["deadline"], str), "invalid rule deadline")
            calendar_day(rule["deadline"])
        if rule["event"] in {"scheduled-end-of-life", "end-of-active-support"}:
            _require("deadline" in rule, "missing event deadline")
        if rule["event"] == "scheduled-end-of-life":
            _require(rule["severity"] == "low", "invalid scheduled event severity")
        if "usage" in rule:
            _require(
                isinstance(rule["usage"], list)
                and all(isinstance(item, dict) for item in rule["usage"]),
                "invalid rule usage",
            )
        provenance = rule.get("provenance")
        _require(
            isinstance(provenance, dict)
            and (
                provenance.get("method") in ("manual", "upstream", "imported")
                or (legacy_provenance and "method" not in provenance)
            )
            and all(
                isinstance(provenance.get(key), str) and provenance[key]
                for key in ("observedAt", "reviewedAt", "reviewer")
            ),
            "invalid rule provenance",
        )
        calendar_day(provenance["observedAt"])
        calendar_day(provenance["reviewedAt"])
        sources = rule.get("sources")
        _require(
            isinstance(sources, list) and bool(sources), "rule requires source evidence"
        )
        for source in sources:
            _require(
                isinstance(source, dict)
                and all(
                    isinstance(source.get(key), str) and source[key]
                    for key in ("title", "url", "accessedAt")
                )
                and source["url"].startswith("https://"),
                "invalid rule source",
            )
            calendar_day(source["accessedAt"])
    return rules


def _bundle(document: dict) -> list:
    _require(set(document) == {"manifest", "files"}, "invalid bundle envelope")
    manifest = document["manifest"]
    files = document["files"]
    _require(
        isinstance(manifest, dict) and isinstance(files, dict),
        "invalid bundle envelope",
    )
    format_ = manifest.get("schemaVersion")
    _require(format_ in (_FORMAT_V1, _FORMAT_V2), "unsupported bundle format")
    if format_ == _FORMAT_V2:
        _require(
            type(manifest.get("sequence")) is int and manifest["sequence"] > 0,
            "invalid bundle sequence",
        )
    _require(
        all(
            isinstance(manifest.get(key), str)
            for key in ("version", "createdAt", "minimumEbbVersion", "contentDigest")
        ),
        "invalid bundle manifest",
    )
    version = manifest["version"]
    _require(
        bool(re.fullmatch(r"[0-9]{4}\.[0-9]{2}\.[0-9]{2}(?:\.[1-9][0-9]*)?", version)),
        "invalid bundle version",
    )
    calendar_day(version[:10].replace(".", "-"))
    created = manifest["createdAt"]
    _require(
        bool(
            re.fullmatch(
                r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z", created
            )
        ),
        "invalid creation time",
    )
    datetime.fromisoformat(created)
    _require(
        bool(
            re.fullmatch(
                r"[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?",
                manifest["minimumEbbVersion"],
            )
        ),
        "invalid minimum Ebb version",
    )

    entries = manifest.get("files")
    _require(isinstance(entries, list) and bool(entries), "bundle has no file entries")
    hashes: dict[str, str] = {}
    rules = []
    for entry in entries:
        _require(
            isinstance(entry, dict) and isinstance(entry.get("path"), str),
            "invalid bundle file entry",
        )
        path = entry["path"]
        _require(
            bool(re.fullmatch(rf"registry/{_SLUG}\.json", path))
            and path in files
            and path not in hashes,
            f"missing, duplicate, or invalid bundle path: {path}",
        )
        content = _canonical(files[path])
        digest = _sha(content)
        _require(
            type(entry.get("bytes")) is int
            and entry["bytes"] == len(content)
            and entry.get("sha256") == digest,
            f"bundle file integrity check failed: {path}",
        )
        hashes[path] = digest
        if entry.get("kind") == "registry":
            registry = files[path]
            # Previously published v1 bundles predate the required method field.
            registry_rules = _registry(
                registry, legacy_provenance=format_ == _FORMAT_V1
            )
            ecosystem = registry["ecosystem"]
            _require(
                entry.get("ecosystem") == ecosystem
                and path == f"registry/{ecosystem}.json"
                and entry.get("schemaVersion") == _REGISTRY
                and type(entry.get("rules")) is int
                and entry["rules"] == len(registry_rules)
                and type(entry.get("maxReviewAgeDays")) is int
                and entry["maxReviewAgeDays"] > 0
                and entry["maxReviewAgeDays"]
                == registry.get("freshness", {}).get(
                    "maxReviewAgeDays", entry["maxReviewAgeDays"]
                )
                and manifest.get("ecosystem", ecosystem) == ecosystem,
                f"bundle registry metadata mismatch: {path}",
            )
            rules.extend(registry_rules)
        else:
            _require(
                entry.get("kind") == "sha-map"
                and path.endswith("-shas.json")
                and isinstance(files[path], dict),
                f"invalid bundle file kind: {path}",
            )
    _require(hashes.keys() == files.keys(), "bundle contains undeclared files")
    lines = [f"{path} {hashes[path]}" for path in sorted(hashes)]
    digest = "sha256:" + _sha("".join(f"{line}\n" for line in lines).encode())
    _require(manifest["contentDigest"] == digest, "bundle content digest mismatch")
    if "digestList" in manifest:
        _require(manifest["digestList"] == lines, "bundle digest list mismatch")
    if "digests" in manifest:
        _require(manifest["digests"] == hashes, "bundle digest index mismatch")
    return rules


def _read(stream: BinaryIO) -> bytes:
    raw = stream.read(_MAX_BYTES + 1)
    _require(len(raw) <= _MAX_BYTES, "lifecycle data exceeds 16 MiB")
    return raw


def load(source: str | Path, *, expected_sha256: str | None = None) -> Reader:
    """Read a local path or explicit HTTP(S) URL. Verify a trusted transport hash if supplied."""
    if isinstance(source, str) and "://" in source:
        target = urlsplit(source)
        _require(
            target.scheme in ("https", "http") and bool(target.hostname),
            "expected an HTTP(S) URL",
        )
        with urlopen(source, timeout=15) as response:
            _require(
                urlsplit(response.geturl()).scheme in ("https", "http"),
                "unsupported URL redirect",
            )
            raw = _read(response)
    else:
        with Path(source).open("rb") as stream:
            raw = _read(stream)
    if expected_sha256 is not None:
        _require(expected_sha256 == _sha(raw), "transport SHA-256 mismatch")
    document = json.loads(
        raw.decode("utf-8"),
        object_pairs_hook=_unique_pairs,
        parse_int=_integer,
        parse_float=_invalid_number,
        parse_constant=_invalid_number,
    )
    rules = (
        _bundle(document)
        if isinstance(document, dict) and "manifest" in document
        else _registry(document)
    )
    return Reader(rules)
