"""Evidence per attempt item (spec section 5). Pure."""

from __future__ import annotations

USABLE_VERDICTS = ("right", "partial", "wrong")
EXECUTION_MISTAKES = ("calculation_slip", "sign_or_unit_error", "misread_question")
MISTAKE_KEYS = (
    "concept_gap",
    "wrong_formula",
    "calculation_slip",
    "sign_or_unit_error",
    "misread_question",
    "incomplete",
    "unknown",
)


def evidence(state: str, is_correct: bool | None, verdict: str | None, mistake_type: str | None) -> float | None:
    """Maps an item outcome to evidence in [0, 1]; None means excluded (not reached).

    `verdict` is None when there was no explanation (or it was too short to analyse).
    """
    if state == "not_reached" or state == "unseen":
        return None
    if state == "skipped":
        return 0.15
    usable = verdict in USABLE_VERDICTS
    if is_correct:
        if not usable:
            return 0.85
        return 0.4 if verdict == "wrong" else 1.0
    if not usable:
        return 0.1
    if verdict == "wrong":
        return 0.0
    if verdict == "right":
        # The method would reach the answer, so the error was in execution (DECISIONS.md).
        return 0.5
    # partial
    return 0.5 if mistake_type in EXECUTION_MISTAKES else 0.25


def mistake_key(state: str, is_correct: bool | None, verdict: str | None, mistake_type: str | None) -> str | None:
    """The mistake-breakdown bucket for an item, or None when it is not a wrong answer."""
    if state != "answered" or is_correct:
        return None
    if verdict not in USABLE_VERDICTS or mistake_type in (None, "none"):
        return "unknown"
    return mistake_type if mistake_type in MISTAKE_KEYS else "unknown"
