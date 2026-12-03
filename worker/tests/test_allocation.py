import random
from collections import Counter

import pytest
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from worker.allocation import (
    BankQuestion,
    HistoryItem,
    UnitHistory,
    allocate,
    largest_remainder,
    order_no_adjacent,
    rank_units,
    slot_difficulties,
    target_difficulty,
    unit_histories,
)
from worker.config import app_config, syllabus
from worker.mastery import UnitMastery

UNITS = syllabus()["units"]
UNIT_IDS = [u["id"] for u in UNITS]
CFG = app_config()


@pytest.fixture(scope="module")
def bank_q(bank):
    return [
        BankQuestion(q["id"], q["unit_id"], q["type"], q["difficulty"], q["skill"], q["source_kind"]) for q in bank
    ]


def run(bank_q, mastery, history=None, recent=None, set_id="set-1"):
    return allocate(
        set_id=set_id,
        units=UNITS,
        mastery=mastery,
        history=history or {},
        recent_sets=recent or [],
        bank=bank_q,
        cfg=CFG,
    )


def check_invariants(bank_q, mastery, ids, debug, recent):
    by_id = {q.id: q for q in bank_q}
    slots = debug["slots"]
    # Exactly 30 distinct live questions.
    assert len(ids) == 30 and len(set(ids)) == 30
    assert all(i in by_id for i in ids)
    assert sorted(ids) == sorted(s["question_id"] for s in slots)
    # 24 MCQ / 6 numerical slots; a picked type differs only with a recorded fallback.
    assert Counter(s["type"] for s in slots) == {"mcq": 24, "numerical": 6}
    for s in slots:
        if s["picked_type"] != s["type"] or s["picked_unit_id"] != s["unit_id"]:
            assert s["fallbacks"]
    picked_types = Counter(by_id[i].type for i in ids)
    converted = sum(1 for s in slots if s["picked_type"] != s["type"])
    if not converted:
        assert picked_types == {"mcq": 24, "numerical": 6}
    # Weak group holds 18 (unless every unassessed unit needed a rebalanced slot).
    weak = set(debug["groups"]["weak"])
    if not debug["rebalanced"]:
        assert sum(1 for s in slots if s["unit_id"] in weak) == 18
    # Every not-assessed unit gets at least one slot; nobody gets more than 4.
    per_unit = Counter(s["unit_id"] for s in slots)
    for u in UNIT_IDS:
        if u not in mastery:
            assert per_unit[u] >= 1, u
    assert max(per_unit.values()) <= 4
    # Nothing from the last 5 sets unless recorded as a fallback.
    recent_ids = {q for s in (recent or [])[:5] for q in s}
    for s in slots:
        if s["question_id"] in recent_ids:
            assert "repeat_recent" in s["fallbacks"]
    # No two consecutive questions share a unit.
    units_in_order = [by_id[i].unit_id for i in ids]
    assert all(a != b for a, b in zip(units_in_order, units_in_order[1:]))


mastery_maps = st.dictionaries(
    st.sampled_from(UNIT_IDS),
    st.builds(UnitMastery, st.floats(0, 100), st.floats(0.5, 20)),
    max_size=19,
)


@settings(max_examples=150, deadline=None, suppress_health_check=[HealthCheck.function_scoped_fixture])
@given(mastery=mastery_maps, n_recent=st.integers(0, 7), seed=st.integers(0, 10**6))
def test_invariants_random_mastery(bank_q, mastery, n_recent, seed):
    rng = random.Random(seed)
    ids = [q.id for q in bank_q]
    recent = [rng.sample(ids, 30) for _ in range(n_recent)]
    history = {
        u: UnitHistory(
            latest_mistakes=set(rng.sample(["calculation_slip", "concept_gap", "sign_or_unit_error"], rng.randint(0, 2))),
            last_two=[(rng.random() < 0.5, rng.choice([None, "right", "wrong"])) for _ in range(rng.randint(0, 2))],
            latest_mistake=rng.choice([None, "concept_gap", "calculation_slip"]),
            top_recent_mistake=rng.choice([None, "wrong_formula", "calculation_slip"]),
        )
        for u in rng.sample(UNIT_IDS, rng.randint(0, 19))
    }
    out, debug = run(bank_q, mastery, history, recent, set_id=f"s{seed}")
    check_invariants(bank_q, mastery, out, debug, recent)


def test_second_set_after_diagnostic_needs_no_repeats(bank_q, diagnostic):
    mastery = {u: UnitMastery(30.0 + 3 * i, 2.0) for i, u in enumerate(UNIT_IDS)}
    recent = [[q["id"] for q in diagnostic]]
    ids, debug = run(bank_q, mastery, recent=recent)
    check_invariants(bank_q, mastery, ids, debug, recent)
    assert not set(ids) & set(recent[0])
    assert all("repeat_recent" not in s["fallbacks"] for s in debug["slots"])


def test_no_mastery_at_all_still_fills(bank_q):
    ids, debug = run(bank_q, {})
    check_invariants(bank_q, {}, ids, debug, [])
    assert len(debug["rebalanced"]) == 2  # 6 unassessed strong units, 4 strong slots


def test_deterministic_for_a_set_id(bank_q):
    m = {"U01": UnitMastery(50, 2)}
    assert run(bank_q, m, set_id="abc")[0] == run(bank_q, m, set_id="abc")[0]
    assert run(bank_q, m, set_id="abc")[0] != run(bank_q, m, set_id="xyz")[0]


def test_fails_when_bank_too_small(bank_q):
    ids, debug = run(bank_q[:25], {})
    assert ids == [] and debug["gap"] == 5


def test_rank_units():
    m = {"U01": UnitMastery(50, 2), "U02": UnitMastery(50, 1), "U03": UnitMastery(10, 5)}
    ranked = rank_units(["U01", "U02", "U03", "U04", "U05"], m)
    assert ranked == ["U04", "U05", "U03", "U02", "U01"]


def test_largest_remainder_bounds():
    needs = {"a": 100, "b": 100, "c": 5, "d": 1, "e": 1, "f": 0}
    alloc = largest_remainder(list(needs), needs, 18, 1, 4)
    assert sum(alloc.values()) == 18
    assert all(1 <= n <= 4 for n in alloc.values())
    assert alloc["a"] == alloc["b"] == 4


def test_target_difficulty_rules():
    assert target_difficulty("U01", {}, None) == "easy"
    m = {"U01": UnitMastery(55, 2)}
    assert target_difficulty("U01", m, None) == "medium"
    assert target_difficulty("U01", {"U01": UnitMastery(71, 2)}, None) == "hard"
    up = UnitHistory(last_two=[(True, "right"), (True, None)])
    assert target_difficulty("U01", m, up) == "hard"
    not_up = UnitHistory(last_two=[(True, "right"), (True, "wrong")])
    assert target_difficulty("U01", m, not_up) == "medium"
    down = UnitHistory(last_two=[(False, "wrong")], latest_mistake="concept_gap")
    assert target_difficulty("U01", m, down) == "easy"
    assert slot_difficulties("hard", 4) == ["hard", "hard", "medium", "hard"]
    assert slot_difficulties("easy", 3) == ["easy", "medium", "easy"]


def test_unit_histories():
    items = [
        HistoryItem("U01", 0, 2, False, "partial", "calculation_slip"),
        HistoryItem("U01", 0, 1, True, "right", "none"),
        HistoryItem("U01", 1, 5, False, "wrong", "concept_gap"),
        HistoryItem("U01", 1, 4, False, "wrong", "concept_gap"),
        HistoryItem("U02", 0, 1, False, None, None),
    ]
    h = unit_histories(items)
    assert h["U01"].latest_mistakes == {"calculation_slip"}
    assert h["U01"].last_two == [(False, "partial"), (True, "right")]
    assert h["U01"].latest_mistake == "calculation_slip"
    assert h["U01"].top_recent_mistake == "concept_gap"
    assert h["U02"].latest_mistake is None and h["U02"].latest_mistakes == set()


def test_order_no_adjacent():
    items = [(f"q{i}", u) for i, u in enumerate("AAAABBBBCCCCDDEEFF")]
    out = order_no_adjacent(items, random.Random(1))
    units = [dict(items)[q] for q in out]
    assert sorted(out) == sorted(q for q, _ in items)
    assert all(a != b for a, b in zip(units, units[1:]))
