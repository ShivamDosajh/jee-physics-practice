import pytest

from worker.evidence import evidence, mistake_key


@pytest.mark.parametrize(
    "state,correct,verdict,mistake,expected",
    [
        # Correct; verdict right or partial -> 1.0
        ("answered", True, "right", "none", 1.0),
        ("answered", True, "partial", "calculation_slip", 1.0),
        # Correct; no explanation or insufficient -> 0.85
        ("answered", True, None, None, 0.85),
        ("answered", True, "insufficient", "none", 0.85),
        # Correct; verdict wrong (likely guess) -> 0.4
        ("answered", True, "wrong", "concept_gap", 0.4),
        # Wrong; right or partial with an execution mistake -> 0.5
        ("answered", False, "right", "calculation_slip", 0.5),
        ("answered", False, "partial", "calculation_slip", 0.5),
        ("answered", False, "partial", "sign_or_unit_error", 0.5),
        ("answered", False, "partial", "misread_question", 0.5),
        # Wrong; partial with any other mistake -> 0.25
        ("answered", False, "partial", "concept_gap", 0.25),
        ("answered", False, "partial", "wrong_formula", 0.25),
        ("answered", False, "partial", "incomplete", 0.25),
        # Skipped -> 0.15
        ("skipped", None, None, None, 0.15),
        # Wrong; no explanation or insufficient -> 0.1
        ("answered", False, None, None, 0.1),
        ("answered", False, "insufficient", "none", 0.1),
        # Wrong; verdict wrong -> 0
        ("answered", False, "wrong", "concept_gap", 0.0),
        # Not reached -> excluded
        ("not_reached", None, None, None, None),
    ],
)
def test_evidence_table(state, correct, verdict, mistake, expected):
    assert evidence(state, correct, verdict, mistake) == expected


def test_wrong_with_right_method_counts_as_execution_error():
    assert evidence("answered", False, "right", "none") == 0.5


def test_mistake_keys():
    assert mistake_key("answered", False, None, None) == "unknown"
    assert mistake_key("answered", False, "insufficient", "concept_gap") == "unknown"
    assert mistake_key("answered", False, "wrong", "wrong_formula") == "wrong_formula"
    assert mistake_key("answered", False, "right", "none") == "unknown"
    assert mistake_key("answered", True, "partial", "calculation_slip") is None
    assert mistake_key("skipped", None, None, None) is None
