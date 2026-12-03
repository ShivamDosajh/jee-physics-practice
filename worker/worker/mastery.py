"""Unit test scores, mastery updates and cluster values (spec section 5). Pure."""

from __future__ import annotations

from dataclasses import dataclass
from statistics import median
from typing import Iterable


@dataclass(frozen=True)
class UnitMastery:
    score: float  # 0..100
    evidence_weight: float


@dataclass(frozen=True)
class ScoredItem:
    unit_id: str
    difficulty: str
    evidence: float | None  # None = excluded


def unit_test_scores(items: Iterable[ScoredItem], difficulty_weights: dict[str, float]) -> dict[str, tuple[float, float]]:
    """unit_id -> (test score 0..100, sum of weights) over the included items."""
    num: dict[str, float] = {}
    den: dict[str, float] = {}
    for it in items:
        if it.evidence is None:
            continue
        w = difficulty_weights[it.difficulty]
        num[it.unit_id] = num.get(it.unit_id, 0.0) + it.evidence * w
        den[it.unit_id] = den.get(it.unit_id, 0.0) + w
    return {u: (100.0 * num[u] / den[u], den[u]) for u in den}


def update_mastery(
    prior: dict[str, UnitMastery],
    tests: dict[str, tuple[float, float]],
    recent_weight: float,
) -> dict[str, UnitMastery]:
    """New mastery for every unit: untested units keep their prior value."""
    out = dict(prior)
    for unit, (score, weight) in tests.items():
        old = prior.get(unit)
        if old is None:
            out[unit] = UnitMastery(score, weight)
        else:
            out[unit] = UnitMastery(
                recent_weight * score + (1 - recent_weight) * old.score,
                old.evidence_weight + weight,
            )
    return out


@dataclass(frozen=True)
class ClusterValue:
    value: float | None
    low_confidence: bool


def cluster_values(
    mastery: dict[str, UnitMastery],
    units: list[dict],
    clusters: list[dict],
    low_confidence_below: float = 4.0,
) -> dict[str, ClusterValue]:
    """Evidence-weighted mean of the cluster's units; None when no unit has mastery."""
    out: dict[str, ClusterValue] = {}
    for c in clusters:
        members = [mastery[u["id"]] for u in units if u["cluster_id"] == c["id"] and u["id"] in mastery]
        total = sum(m.evidence_weight for m in members)
        if not members:
            value = None
        elif total > 0:
            value = sum(m.score * m.evidence_weight for m in members) / total
        else:
            value = sum(m.score for m in members) / len(members)
        out[c["id"]] = ClusterValue(value, total < low_confidence_below)
    return out


def median_or_none(values: list[float]) -> float | None:
    return float(median(values)) if values else None
