"""Report JSON builder (spec section 5; type in apps/web/lib/report.ts). Pure."""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from typing import Any, Callable

from .evidence import MISTAKE_KEYS, evidence, mistake_key
from .mastery import (
    ClusterValue,
    ScoredItem,
    UnitMastery,
    cluster_values,
    median_or_none,
    unit_test_scores,
    update_mastery,
)

MIN_EXPLANATION_CHARS = 15


@dataclass(frozen=True)
class ItemRecord:
    position: int
    question_id: str
    unit_id: str
    type: str  # 'mcq' | 'numerical'
    difficulty: str
    stem: str
    options: list[dict] | None
    correct_option: str | None
    correct_numeric: float | None
    solution: str
    state: str  # 'answered' | 'skipped' | 'not_reached'
    selected_option: str | None
    numeric_answer: float | None
    is_correct: bool | None
    marks: int | None
    time_ms: int
    reasoning_text: str | None
    verdict: str | None = None  # None: no explanation was analysed
    mistake_type: str | None = None
    note: str | None = None


def has_explanation(text: str | None) -> bool:
    """At least 15 non-space characters (spec section 5, step 2)."""
    return bool(text) and len("".join(text.split())) >= MIN_EXPLANATION_CHARS


def format_number(x: float) -> str:
    """Plain decimal form: 5.0 -> '5', 3.32 -> '3.32', no exponent notation."""
    if float(x).is_integer():
        return str(int(x))
    return f"{x:.6f}".rstrip("0").rstrip(".")


def student_answer(it: ItemRecord) -> str | None:
    if it.state != "answered":
        return None
    if it.type == "mcq":
        return it.selected_option
    return None if it.numeric_answer is None else format_number(it.numeric_answer)


def correct_answer(it: ItemRecord) -> str:
    if it.type == "mcq":
        return it.correct_option or ""
    return format_number(it.correct_numeric) if it.correct_numeric is not None else ""


def item_evidence(it: ItemRecord) -> float | None:
    return evidence(it.state, it.is_correct, it.verdict, it.mistake_type)


def pct(n: float, d: float) -> float:
    return round(100.0 * n / d, 1) if d else 0.0


def r1(x: float | None) -> float | None:
    return None if x is None else round(x, 1)


def build_unit_rows(
    items: list[ItemRecord],
    tests: dict[str, tuple[float, float]],
    prior: dict[str, UnitMastery],
    new: dict[str, UnitMastery],
    syllabus: dict,
) -> list[dict[str, Any]]:
    """Per-unit rows in syllabus order, plus `top_mistake` (used for the reason text, then dropped)."""
    rows = []
    for u in sorted(syllabus["units"], key=lambda u: u["sort"]):
        mine = [it for it in items if it.unit_id == u["id"]]
        answered_times = [it.time_ms for it in mine if it.state == "answered"]
        mistakes = Counter(
            k for it in mine if (k := mistake_key(it.state, it.is_correct, it.verdict, it.mistake_type)) and k != "unknown"
        )
        test = tests.get(u["id"])
        cur = new.get(u["id"])
        old = prior.get(u["id"])
        rows.append(
            {
                "id": u["id"],
                "name": u["name"],
                "cluster_id": u["cluster_id"],
                "questions": len(mine),
                "correct": sum(1 for it in mine if it.state == "answered" and it.is_correct),
                "wrong": sum(1 for it in mine if it.state == "answered" and not it.is_correct),
                "skipped": sum(1 for it in mine if it.state == "skipped"),
                "not_reached": sum(1 for it in mine if it.state == "not_reached"),
                "test_score": r1(test[0]) if test else None,
                "mastery": r1(cur.score) if cur else None,
                "delta": r1(cur.score - old.score) if (cur and old and test) else None,
                "median_time_ms": median_or_none(answered_times),
                "top_mistake": mistakes.most_common(1)[0][0] if mistakes else None,
            }
        )
    return rows


UNIT_KEYS = ("id", "name", "cluster_id", "questions", "correct", "test_score", "mastery", "delta", "median_time_ms")


def build_report(
    *,
    attempt_id: str,
    status: str,
    elapsed_ms: int,
    set_seq: int,
    kind: str,
    items: list[ItemRecord],
    prior: dict[str, UnitMastery],
    syllabus: dict,
    cfg: dict,
    reasons_fn: Callable[[list[dict[str, Any]]], dict[str, str]],
) -> tuple[dict[str, Any], dict[str, UnitMastery], dict[str, tuple[float, float]]]:
    """Returns (report json, new mastery, unit test scores)."""
    items = sorted(items, key=lambda it: it.position)
    scored = [ScoredItem(it.unit_id, it.difficulty, item_evidence(it)) for it in items]
    tests = unit_test_scores(scored, cfg["difficulty_weights"])
    new = update_mastery(prior, tests, cfg["mastery_recent_weight"])

    answered = [it for it in items if it.state == "answered"]
    correct = [it for it in answered if it.is_correct]
    wrong = [it for it in answered if not it.is_correct]
    skipped = [it for it in items if it.state == "skipped"]
    not_reached = [it for it in items if it.state == "not_reached"]
    total = len(items)
    slow_ms = cfg["slow_threshold_ms"]
    accuracy = pct(len(correct), len(answered))
    attempt_rate = pct(len(answered), total)

    # Clusters: current vs. before this attempt.
    units, clusters_cfg = syllabus["units"], sorted(syllabus["clusters"], key=lambda c: c["sort"])
    now_c = cluster_values(new, units, clusters_cfg)
    before_c: dict[str, ClusterValue] = cluster_values(prior, units, clusters_cfg)
    clusters = [
        {
            "id": c["id"],
            "name": c["name"],
            "mastery": r1(now_c[c["id"]].value),
            "previous": None if kind == "diagnostic" else r1(before_c[c["id"]].value),
            "low_confidence": now_c[c["id"]].low_confidence,
        }
        for c in clusters_cfg
    ]

    rows = build_unit_rows(items, tests, prior, new, syllabus)
    reasons = reasons_fn(rows)
    unit_out = [{**{k: r[k] for k in UNIT_KEYS}, "reason": reasons.get(r["id"], "")} for r in rows]

    tested = [r for r in rows if r["test_score"] is not None]
    by_mastery = sorted(tested, key=lambda r: (-(r["mastery"] or 0), r["id"]))
    strengths = [r["id"] for r in by_mastery[:3]]
    gap_pool = [r for r in tested if r["id"] not in strengths]
    gaps = [r["id"] for r in sorted(gap_pool, key=lambda r: (r["mastery"] or 0, r["id"]))[:3]]
    not_assessed = [r["id"] for r in rows if r["mastery"] is None]

    explained = [it for it in answered if it.verdict is not None]
    usable = [it for it in explained if it.verdict != "insufficient"]
    right = [it for it in usable if it.verdict == "right"]

    mistakes = {k: 0 for k in MISTAKE_KEYS}
    for it in items:
        k = mistake_key(it.state, it.is_correct, it.verdict, it.mistake_type)
        if k:
            mistakes[k] += 1

    questions = [
        {
            "position": it.position,
            "question_id": it.question_id,
            "unit_id": it.unit_id,
            "type": it.type,
            "stem": it.stem,
            "options": it.options,
            "student_answer": student_answer(it),
            "correct_answer": correct_answer(it),
            "is_correct": it.is_correct if it.state == "answered" else None,
            "marks": it.marks or 0,
            "state": it.state if it.state != "unseen" else "not_reached",
            "time_ms": int(it.time_ms),
            "slow": it.time_ms > slow_ms,
            "reasoning_text": it.reasoning_text if it.reasoning_text else None,
            "verdict": it.verdict,
            "mistake_type": it.mistake_type,
            "note": it.note,
            "solution": it.solution,
        }
        for it in items
    ]

    report = {
        "attempt_id": attempt_id,
        "set_seq": set_seq,
        "kind": kind,
        "headline": {
            "score": sum(it.marks or 0 for it in items),
            "max_score": 120,
            "correct": len(correct),
            "wrong": len(wrong),
            "skipped": len(skipped),
            "not_reached": len(not_reached),
            "accuracy_pct": accuracy,
            "attempt_rate_pct": attempt_rate,
            "time_used_ms": int(elapsed_ms),
            "status": status,
        },
        "clusters": clusters,
        "units": unit_out,
        "strengths": strengths,
        "gaps": gaps,
        "not_assessed": not_assessed,
        "lenses": {
            "accuracy_pct": accuracy,
            "speed": {
                "median_ms": median_or_none([it.time_ms for it in answered]),
                "pace_ms": cfg["pace_ms_per_question"],
                "slow_count": sum(1 for q in questions if q["slow"]),
            },
            "method": {"explained": len(explained), "right_pct": pct(len(right), len(usable)) if usable else None},
            "temperament": {
                "attempt_rate_pct": attempt_rate,
                "marks_lost": -sum(it.marks for it in wrong if it.marks and it.marks < 0),
                "likely_guesses": sum(1 for it in wrong if it.time_ms < cfg["guess_threshold_ms"]),
            },
        },
        "mistakes": mistakes,
        "questions": questions,
    }
    return report, new, tests
