"""Tailored set allocation (spec section 6). Pure: no database, no clock.

`allocate` takes mastery, the user's recent history and the live bank, and returns 30 question
ids in order plus a debug object that records every decision and fallback.
"""

from __future__ import annotations

import hashlib
import math
import random
from collections import Counter
from dataclasses import dataclass, field
from typing import Any

from .mastery import UnitMastery

DIFFS = ("easy", "medium", "hard")
SOURCE_RANK = {"pyq": 0, "ai_variant": 1, "dev_seed": 2}
EXECUTION_MISTAKES = {"calculation_slip", "sign_or_unit_error"}
CONCEPT_MISTAKES = {"concept_gap", "wrong_formula"}


@dataclass(frozen=True)
class BankQuestion:
    id: str
    unit_id: str
    type: str  # 'mcq' | 'numerical'
    difficulty: str
    skill: str
    source_kind: str
    attempts: int = 0


@dataclass
class UnitHistory:
    """What the allocator needs to know about a unit from the user's past attempts."""

    latest_mistakes: set[str] = field(default_factory=set)  # mistakes in the latest attempt with this unit
    last_two: list[tuple[bool, str | None]] = field(default_factory=list)  # (is_correct, verdict), newest first
    latest_mistake: str | None = None  # mistake type of the newest answered item
    top_recent_mistake: str | None = None


@dataclass(frozen=True)
class HistoryItem:
    """One answered item from a finished attempt, for building UnitHistory."""

    unit_id: str
    attempt_rank: int  # 0 = newest attempt
    order: int  # larger = answered later within the attempt
    is_correct: bool
    verdict: str | None
    mistake_type: str | None


def usable_mistake(verdict: str | None, mistake: str | None) -> str | None:
    if verdict in ("right", "partial", "wrong") and mistake and mistake != "none":
        return mistake
    return None


def unit_histories(items: list[HistoryItem], recent_attempts: int = 3) -> dict[str, UnitHistory]:
    """Builds per-unit history from answered items of the user's finished attempts."""
    out: dict[str, UnitHistory] = {}
    by_unit: dict[str, list[HistoryItem]] = {}
    for it in items:
        by_unit.setdefault(it.unit_id, []).append(it)
    for unit, its in by_unit.items():
        its.sort(key=lambda i: (i.attempt_rank, -i.order))  # newest first
        latest_rank = its[0].attempt_rank
        latest = [i for i in its if i.attempt_rank == latest_rank]
        recent = Counter(
            m for i in its if i.attempt_rank < latest_rank + recent_attempts if (m := usable_mistake(i.verdict, i.mistake_type))
        )
        out[unit] = UnitHistory(
            latest_mistakes={m for i in latest if (m := usable_mistake(i.verdict, i.mistake_type))},
            last_two=[(i.is_correct, i.verdict) for i in its[:2]],
            latest_mistake=usable_mistake(its[0].verdict, its[0].mistake_type),
            top_recent_mistake=recent.most_common(1)[0][0] if recent else None,
        )
    return out


# ---------------------------------------------------------------- steps 1-2


def rank_units(unit_ids: list[str], mastery: dict[str, UnitMastery]) -> list[str]:
    """Not assessed first (by id), then mastery ascending, ties: lower evidence weight, then id."""
    unassessed = sorted(u for u in unit_ids if u not in mastery)
    assessed = sorted(
        (u for u in unit_ids if u in mastery),
        key=lambda u: (mastery[u].score, mastery[u].evidence_weight, u),
    )
    return unassessed + assessed


def need(unit: str, mastery: dict[str, UnitMastery]) -> float:
    m = mastery.get(unit)
    return 100.0 if m is None else max(0.0, 100.0 - m.score)


def largest_remainder(units: list[str], needs: dict[str, float], total: int, lo: int, hi: int) -> dict[str, int]:
    """Splits `total` slots in proportion to need, each unit within [lo, hi]."""
    if not units:
        return {}
    weights = {u: needs[u] for u in units}
    if sum(weights.values()) <= 0:
        weights = {u: 1.0 for u in units}
    s = sum(weights.values())
    quota = {u: total * weights[u] / s for u in units}
    alloc = {u: min(hi, max(lo, math.floor(quota[u]))) for u in units}
    order = list(units)  # rank order breaks ties
    while sum(alloc.values()) < total:
        cands = [u for u in order if alloc[u] < hi]
        if not cands:
            break
        best = max(cands, key=lambda u: (quota[u] - alloc[u], -order.index(u)))
        alloc[best] += 1
    while sum(alloc.values()) > total:
        cands = [u for u in order if alloc[u] > lo]
        if not cands:
            break
        worst = min(cands, key=lambda u: (quota[u] - alloc[u], -order.index(u)))
        alloc[worst] -= 1
    return alloc


# ---------------------------------------------------------------- steps 4-5


def shift(diff: str, by: int) -> str:
    return DIFFS[min(2, max(0, DIFFS.index(diff) + by))]


def target_difficulty(unit: str, mastery: dict[str, UnitMastery], hist: UnitHistory | None) -> str:
    m = mastery.get(unit)
    if m is None or m.score < 40:
        target = "easy"
    elif m.score <= 70:
        target = "medium"
    else:
        target = "hard"
    if hist:
        if len(hist.last_two) == 2 and all(c and v != "wrong" for c, v in hist.last_two):
            target = shift(target, +1)
        elif hist.latest_mistake in CONCEPT_MISTAKES:
            target = shift(target, -1)
    return target


def slot_difficulties(target: str, n: int) -> list[str]:
    """target, target + 1, target - 1 (clamped), repeating."""
    cycle = [target, shift(target, +1), shift(target, -1)]
    return [cycle[i % 3] for i in range(n)]


# ---------------------------------------------------------------- allocate


@dataclass
class Slot:
    unit: str
    type: str
    difficulty: str
    skill: str | None
    question_id: str | None = None
    fallbacks: list[str] = field(default_factory=list)
    picked_unit: str | None = None
    picked_type: str | None = None


def seed_from(set_id: str) -> int:
    return int.from_bytes(hashlib.sha256(set_id.encode()).digest()[:8], "big")


def order_no_adjacent(items: list[tuple[str, str]], rng: random.Random) -> list[str]:
    """Shuffles (question_id, unit) pairs, then reorders so no two neighbours share a unit."""
    pool = list(items)
    rng.shuffle(pool)
    out: list[tuple[str, str]] = []
    while pool:
        counts = Counter(u for _, u in pool)
        prev = out[-1][1] if out else None
        # Take the unit with the most left (avoids dead ends); shuffled order breaks ties.
        options = [p for p in pool if p[1] != prev] or pool
        best = max(options, key=lambda p: (counts[p[1]], -pool.index(p)))
        out.append(best)
        pool.remove(best)
    return [q for q, _ in out]


def allocate(
    *,
    set_id: str,
    units: list[dict],
    mastery: dict[str, UnitMastery],
    history: dict[str, UnitHistory],
    recent_sets: list[list[str]],
    bank: list[BankQuestion],
    cfg: dict,
) -> tuple[list[str], dict[str, Any]]:
    """Returns (question ids in order, debug). Fewer than 30 ids means the set failed.

    `recent_sets` lists the user's sets' question ids, newest first. Questions in the newest
    `no_repeat_within_sets` sets are never picked except by the recorded `repeat_recent` fallback.
    """
    alloc_cfg = cfg["allocation"]
    total = cfg["questions_per_test"]
    n_numerical = cfg["numerical_per_test"]
    max_per_unit = alloc_cfg["max_per_unit"]
    rng = random.Random(seed_from(set_id))
    unit_ids = [u["id"] for u in sorted(units, key=lambda u: u["sort"])]
    cluster_of = {u["id"]: u["cluster_id"] for u in units}

    # 1. Rank and group.
    ranked = rank_units(unit_ids, mastery)
    weak, middle, strong = ranked[:6], ranked[6:13], ranked[13:]
    group_of = {u: g for g, us in (("weak", weak), ("middle", middle), ("strong", strong)) for u in us}
    needs = {u: need(u, mastery) for u in unit_ids}

    # 2. Slot counts.
    slots_per_unit = {
        **largest_remainder(weak, needs, alloc_cfg["weak"], 1, max_per_unit),
        **largest_remainder(middle, needs, alloc_cfg["middle"], 1, max_per_unit),
    }
    strong_pick = sorted(strong, key=lambda u: (-needs[u], strong.index(u)))[: alloc_cfg["strong"]]
    slots_per_unit.update(largest_remainder(strong_pick, needs, alloc_cfg["strong"], 1, max_per_unit))
    slots_per_unit = {u: n for u, n in slots_per_unit.items() if n > 0}
    # More than 4 unassessed strong-group units (almost no evidence yet): every unassessed unit
    # still gets one slot, taken from the middle group first, then the weak group (DECISIONS.md).
    rebalanced: list[dict[str, str]] = []
    for u in strong:
        if u in mastery or u in slots_per_unit:
            continue
        donors = [x for x in middle if slots_per_unit.get(x, 0) > 1] or [x for x in weak if slots_per_unit.get(x, 0) > 1]
        if not donors:
            break
        donor = max(donors, key=lambda x: (slots_per_unit[x], ranked.index(x)))
        slots_per_unit[donor] -= 1
        slots_per_unit[u] = 1
        rebalanced.append({"from": donor, "to": u})

    # 3. Numerical slots.
    has_numerical = {q.unit_id for q in bank if q.type == "numerical"}

    def num_score(u: str) -> int:
        h = history.get(u)
        return (2 if h and h.latest_mistakes & EXECUTION_MISTAKES else 0) + (1 if group_of[u] == "weak" else 0)

    eligible = sorted(
        (u for u in slots_per_unit if u in has_numerical), key=lambda u: (-num_score(u), ranked.index(u))
    )
    numerical_count: Counter[str] = Counter()
    for u in eligible[:n_numerical]:
        numerical_count[u] += 1
    # Fewer than 6 eligible units: second numerical slots for units that have room.
    while sum(numerical_count.values()) < n_numerical:
        extra = [u for u in eligible if numerical_count[u] < slots_per_unit[u]]
        if not extra:
            break
        numerical_count[extra[0]] += 1
        eligible = eligible[1:] + eligible[:1]

    # 4-5. Slots with type, difficulty and skill.
    slots: list[Slot] = []
    targets: dict[str, str] = {}
    for u in ranked:
        n = slots_per_unit.get(u, 0)
        if not n:
            continue
        h = history.get(u)
        targets[u] = target_difficulty(u, mastery, h)
        skill = "conceptual" if h and h.top_recent_mistake in CONCEPT_MISTAKES else None
        diffs = slot_difficulties(targets[u], n)
        for i, d in enumerate(diffs):
            t = "numerical" if i < numerical_count[u] else "mcq"
            slots.append(Slot(u, t, d, skill if t == "mcq" else None))

    # 6. Pick questions.
    window = cfg["no_repeat_within_sets"]
    recent_ids = {q for s in recent_sets[:window] for q in s}
    old_ids = {q for s in recent_sets[window:] for q in s}
    last_seen = {}
    for idx, s in enumerate(recent_sets):
        for q in s:
            last_seen.setdefault(q, idx)
    tiebreak = {q.id: rng.random() for q in bank}
    picked: set[str] = set()

    def best(cands: list[BankQuestion], skill: str | None, diff: str) -> BankQuestion | None:
        cands = [q for q in cands if q.id not in picked]
        if not cands:
            return None
        return min(
            cands,
            key=lambda q: (
                abs(DIFFS.index(q.difficulty) - DIFFS.index(diff)),
                0 if skill is None or q.skill == skill else 1,
                SOURCE_RANK.get(q.source_kind, 9),
                q.attempts,
                tiebreak[q.id],
            ),
        )

    def fresh(q: BankQuestion) -> bool:
        return q.id not in recent_ids and q.id not in old_ids

    def older(q: BankQuestion) -> bool:
        return q.id not in recent_ids

    def stages(slot: Slot) -> list[list[tuple[list[str], list[BankQuestion], str | None]]]:
        """Candidate pools per tier, best first. Tiers run across all slots in turn, so one
        unit's fallback never takes a question another unit could use without one."""
        u, t = slot.unit, slot.type
        same = [q for q in bank if q.unit_id == u]
        cluster = [q for q in bank if cluster_of[q.unit_id] == cluster_of[u] and q.unit_id != u]
        own_fresh = [q for q in same if q.type == t and fresh(q)]
        tier0: list[tuple[list[str], list[BankQuestion], str | None]] = []
        if slot.skill:
            tier0.append(([], [q for q in own_fresh if q.skill == slot.skill], slot.skill))
            tier0.append((["ignore_skill"], own_fresh, None))
        else:
            tier0.append(([], own_fresh, None))
        tier1 = [
            (["seen_before"], [q for q in same if q.type == t and older(q)], slot.skill),
            (["same_cluster"], [q for q in cluster if q.type == t and older(q)], slot.skill),
        ]
        if t == "numerical":
            tier1.append((["numerical_to_mcq"], [q for q in same if q.type == "mcq" and older(q)], None))
        tier2 = [(["other_unit"], [q for q in bank if q.type == t and older(q)], None)]
        if t == "numerical":
            tier2.append((["other_unit", "numerical_to_mcq"], [q for q in bank if older(q)], None))
        return [tier0, tier1, tier2]

    tiers = {id(s): stages(s) for s in slots}
    for tier in range(3):
        for slot in slots:
            if slot.question_id:
                continue
            for labels, cands, skill in tiers[id(slot)][tier]:
                chosen = best(cands, skill, slot.difficulty)
                if chosen:
                    labels = list(labels)
                    if chosen.difficulty != slot.difficulty:
                        labels.append("nearest_difficulty")
                    slot.fallbacks = labels
                    picked.add(chosen.id)
                    slot.question_id, slot.picked_unit, slot.picked_type = chosen.id, chosen.unit_id, chosen.type
                    break

    # Last resort (DECISIONS.md): repeat the least recently seen question, same unit first, then
    # the cluster, then anywhere; same type first. Only when the bank has nothing unused left.
    for slot in slots:
        if slot.question_id:
            continue
        u, t, d = slot.unit, slot.type, slot.difficulty
        pools = [
            [q for q in bank if q.unit_id == u],
            [q for q in bank if cluster_of[q.unit_id] == cluster_of[u]],
            bank,
        ]
        for pool in pools:
            cands = [q for q in pool if q.id not in picked]
            if cands:
                chosen = min(
                    cands,
                    key=lambda q: (
                        q.type != t,
                        -last_seen.get(q.id, 10**6),
                        abs(DIFFS.index(q.difficulty) - DIFFS.index(d)),
                        tiebreak[q.id],
                    ),
                )
                slot.fallbacks = ["repeat_recent"]
                if chosen.unit_id != u:
                    slot.fallbacks.append("other_unit")
                picked.add(chosen.id)
                slot.question_id, slot.picked_unit, slot.picked_type = chosen.id, chosen.unit_id, chosen.type
                break
    filled = [s for s in slots if s.question_id]
    # 7. Order.
    ordered = order_no_adjacent([(s.question_id, s.picked_unit) for s in filled], rng) if len(filled) == total else []

    # 8. Bank top-up requests for every slot that needed a fallback.
    topups: list[dict[str, Any]] = []
    for s in slots:
        if s.fallbacks:
            req = {"unit_id": s.unit, "difficulty": s.difficulty, "type": s.type, "count": 3}
            if req not in topups:
                topups.append(req)

    debug = {
        "seed": seed_from(set_id) % 2**31,
        "ranked": ranked,
        "groups": {"weak": weak, "middle": middle, "strong": strong},
        "slots_per_unit": slots_per_unit,
        "rebalanced": rebalanced,
        "numerical_units": dict(numerical_count),
        "targets": targets,
        "slots": [
            {
                "unit_id": s.unit,
                "type": s.type,
                "difficulty": s.difficulty,
                "skill": s.skill,
                "question_id": s.question_id,
                "picked_unit_id": s.picked_unit,
                "picked_type": s.picked_type,
                "fallbacks": s.fallbacks,
            }
            for s in slots
        ],
        "topups": topups,
        "gap": total - len(filled) if len(filled) < total else 0,
    }
    return ordered, debug
