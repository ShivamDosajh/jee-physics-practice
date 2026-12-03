import random

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from worker.config import app_config, syllabus
from worker.llm import MockLLM
from worker.mastery import UnitMastery
from worker.report import ItemRecord, build_report, format_number, has_explanation

STATES = ["answered", "skipped", "not_reached"]
VERDICTS = [None, "right", "partial", "wrong", "insufficient"]
MISTAKES = ["none", "concept_gap", "wrong_formula", "calculation_slip", "sign_or_unit_error", "misread_question", "incomplete"]


def make_items(questions, rng: random.Random) -> list[ItemRecord]:
    out = []
    for pos, q in enumerate(questions, start=1):
        state = rng.choice(STATES)
        correct = rng.random() < 0.5 if state == "answered" else None
        verdict = rng.choice(VERDICTS) if state == "answered" else None
        sel = num = None
        if state == "answered":
            if q["type"] == "mcq":
                sel = q["correct_option"] if correct else next(o for o in "ABCD" if o != q["correct_option"])
            else:
                num = q["numeric_answer"] if correct else q["numeric_answer"] + 1
        out.append(
            ItemRecord(
                position=pos,
                question_id=q["id"],
                unit_id=q["unit_id"],
                type=q["type"],
                difficulty=q["difficulty"],
                stem=q["stem"],
                options=q["options"],
                correct_option=q["correct_option"],
                correct_numeric=q["numeric_answer"],
                solution=q["solution"],
                state=state,
                selected_option=sel,
                numeric_answer=num,
                is_correct=correct,
                marks=(4 if correct else -1) if state == "answered" else 0,
                time_ms=rng.randint(0, 400_000),
                reasoning_text="some explanation text here" if verdict else None,
                verdict=verdict,
                mistake_type=rng.choice(MISTAKES) if verdict else None,
                note="n" if verdict else None,
            )
        )
    return out


def build(items, prior=None, kind="diagnostic"):
    return build_report(
        attempt_id="a1",
        status="submitted",
        elapsed_ms=1_000_000,
        set_seq=1 if kind == "diagnostic" else 2,
        kind=kind,
        items=items,
        prior=prior or {},
        syllabus=syllabus(),
        cfg=app_config(),
        reasons_fn=MockLLM().report_reasons,
    )


@settings(max_examples=60, deadline=None)
@given(seed=st.integers(0, 10_000))
def test_state_counts_sum_to_30(diagnostic, seed):
    items = make_items(diagnostic, random.Random(seed))
    report, new, tests = build(items)
    h = report["headline"]
    assert h["correct"] + h["wrong"] + h["skipped"] + h["not_reached"] == 30
    assert len(report["questions"]) == 30
    assert [q["position"] for q in report["questions"]] == list(range(1, 31))
    assert sum(report["mistakes"].values()) == h["wrong"]
    assert h["score"] == 4 * h["correct"] - h["wrong"]
    assert report["lenses"]["temperament"]["marks_lost"] == h["wrong"]
    assert len(report["clusters"]) == 8 and len(report["units"]) == 19
    assert sum(u["questions"] for u in report["units"]) == 30
    assert all(q["previous"] is None for q in report["clusters"])
    assert len(report["strengths"]) <= 3 and len(report["gaps"]) <= 3
    assert not set(report["strengths"]) & set(report["gaps"])
    for uid in report["not_assessed"]:
        assert uid not in new
    for u in report["units"]:
        assert (u["test_score"] is None) == (u["id"] not in tests)
        assert u["reason"]


def test_no_secrets_missing_and_answers_formatted(diagnostic):
    items = make_items(diagnostic, random.Random(1))
    report, _, _ = build(items)
    for q, it in zip(report["questions"], items):
        assert q["solution"] == it.solution
        if it.type == "numerical":
            assert q["correct_answer"] == format_number(it.correct_numeric)
        if it.state != "answered":
            assert q["student_answer"] is None and q["is_correct"] is None


def test_all_correct_explained_right_gives_full_mastery(diagnostic):
    items = [
        ItemRecord(**{**it.__dict__, "state": "answered", "is_correct": True, "marks": 4, "verdict": "right",
                      "mistake_type": "none", "time_ms": 60_000})
        for it in make_items(diagnostic, random.Random(2))
    ]
    report, new, _ = build(items)
    assert report["headline"]["score"] == 120
    assert report["headline"]["accuracy_pct"] == 100.0
    assert all(m.score == pytest.approx(100.0) for m in new.values())
    assert report["lenses"]["method"] == {"explained": 30, "right_pct": 100.0}
    assert report["not_assessed"] == []
    assert all(c["mastery"] == 100.0 for c in report["clusters"])


def test_previous_clusters_and_delta_on_later_tests(diagnostic):
    prior = {u["id"]: UnitMastery(50.0, 2.0) for u in syllabus()["units"]}
    items = make_items(diagnostic, random.Random(3))
    report, new, tests = build(items, prior, kind="tailored")
    assert all(c["previous"] == 50.0 for c in report["clusters"])
    for u in report["units"]:
        if u["id"] in tests:
            assert u["delta"] == pytest.approx(round(new[u["id"]].score - 50.0, 1), abs=0.11)
        else:
            assert u["delta"] is None and u["mastery"] == 50.0


def test_explanation_threshold():
    assert not has_explanation("v = u + a t")  # 7 non-space chars
    assert not has_explanation(None)
    assert has_explanation("F = ma so a = F/m = 2 m/s2")


def test_format_number():
    assert format_number(5.0) == "5"
    assert format_number(3.32) == "3.32"
    assert format_number(-0.5) == "-0.5"
    assert format_number(1_000_000.0) == "1000000"
