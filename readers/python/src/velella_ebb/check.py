"""Evaluate package lifecycle rules from caller-supplied evidence."""

import re
from collections import defaultdict
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import date
from typing import Any, Literal

from .purl import purl_identity
from .vers import InvalidVersion, UnsupportedScheme, vers_contains

EVENTS = (
    "end-of-life",
    "removed",
    "end-of-support",
    "deprecated",
    "scheduled-end-of-life",
    "end-of-active-support",
    "end-of-extended-support",
)
Rule = Mapping[str, Any]
Status = Literal["affected", "no-match", "unknown", "invalid-version"]
VERSION_LINE = re.compile(r"^v?(?:0+!)?([0-9]+)(?:\.([0-9]+))?", re.IGNORECASE)


def calendar_day(value: str) -> date:
    result = date.fromisoformat(value)
    if result.isoformat() != value:
        raise ValueError(f"expected a UTC calendar day, got {value!r}")
    return result


def _with_release_line_deadline(rule: Rule, version: str) -> Rule:
    deadlines = rule.get("x-release-line-deadlines")
    if not isinstance(deadlines, Mapping):
        return rule
    result = dict(rule)
    result.pop("deadline", None)
    line = VERSION_LINE.match(version.strip())
    if line:
        major = line[1].lstrip("0") or "0"
        minor = (line[2].lstrip("0") or "0") if line[2] is not None else None
        deadline = deadlines.get(f"{major}.{minor}", deadlines.get(major))
        if isinstance(deadline, str):
            calendar_day(deadline)
            result["deadline"] = deadline
    return result


@dataclass(frozen=True)
class Result:
    status: Status
    event: str | None = None
    deadline: str | None = None
    matched_rules: tuple[Rule, ...] = ()
    prediction: Rule | None = None
    matched_via: Literal["alias"] | None = None


class Reader:
    """Index a registry or bundle's rules for offline lookup."""

    def __init__(
        self,
        rules: Iterable[Rule],
        *,
        aliases: Mapping[str, str] | None = None,
        predictions: Iterable[Rule] = (),
    ) -> None:
        self._aliases = {
            purl_identity(key): purl_identity(value)
            for key, value in (aliases or {}).items()
        }
        self._index: dict[str, list[Rule]] = defaultdict(list)
        for rule in rules:
            identity = purl_identity(rule["purl"])
            self._index[self._aliases.get(identity, identity)].append(rule)
        self._predictions: dict[str, list[Rule]] = defaultdict(list)
        for prediction in predictions:
            identity = purl_identity(prediction["purl"])
            self._predictions[self._aliases.get(identity, identity)].append(prediction)

    def check(
        self,
        purl: str,
        version: str,
        as_of: str | date | None = None,
        *,
        historical: bool = True,
    ) -> Result:
        """Check evidence, projecting history only when an as-of day is supplied."""
        day = as_of.isoformat() if isinstance(as_of, date) else as_of
        if day is not None:
            calendar_day(day)

        name = purl_identity(purl)
        identity = self._aliases.get(name, name)
        candidates = [
            rule
            for rule in self._index.get(identity, ())
            if day is None or not historical or rule["provenance"]["observedAt"] <= day
        ]

        def effective_event(rule: Rule) -> str:
            event = rule["event"]
            deadline = rule.get("deadline")
            if (
                historical
                and day
                and event == "scheduled-end-of-life"
                and deadline
                and deadline <= day
            ):
                return "end-of-life"
            return event

        try:
            matched = [
                _with_release_line_deadline(rule, version)
                for rule in candidates
                if not rule.get("usage") and vers_contains(rule["vers"], version)
            ]
        except InvalidVersion:
            return Result("invalid-version")

        prediction = self._prediction(identity, version, matched)
        if not matched:
            return Result(
                "no-match" if candidates else "unknown", prediction=prediction
            )
        matched.sort(
            key=lambda rule: (
                EVENTS.index(effective_event(rule)),
                rule.get("deadline") or "9999-12-32",
            )
        )
        top = matched[0]
        return Result(
            "affected",
            effective_event(top),
            top.get("deadline"),
            tuple(matched),
            prediction,
            "alias" if purl_identity(top["purl"]) != name else None,
        )

    def _prediction(self, purl: str, version: str, matched: list[Rule]) -> Rule | None:
        if any(
            rule["event"] in {"end-of-life", "scheduled-end-of-life"}
            and rule.get("deadline")
            and rule.get("confidence", "confirmed") == "confirmed"
            for rule in matched
        ):
            return None
        for prediction in self._predictions.get(purl, ()):
            try:
                matches = vers_contains(prediction["lineVers"], version)
            except (InvalidVersion, UnsupportedScheme):
                continue
            if matches:
                return {
                    "kind": "predicted",
                    **prediction["predictedEnd"],
                    "confidence": prediction["confidence"],
                }
        return None
