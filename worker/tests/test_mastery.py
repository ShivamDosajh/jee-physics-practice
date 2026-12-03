import pytest

from worker.config import app_config, syllabus
from worker.mastery import ScoredItem, UnitMastery, cluster_values, unit_test_scores, update_mastery

W = {"easy": 0.8, "medium": 1.0, "hard": 1.3}


def test_unit_test_score_is_difficulty_weighted():
    items = [
        ScoredItem("U01", "easy", 1.0),
        ScoredItem("U01", "hard", 0.0),
        ScoredItem("U01", "medium", None),  # not reached: excluded
        ScoredItem("U02", "medium", 0.5),
    ]
    tests = unit_test_scores(items, W)
    assert tests["U01"] == pytest.approx((100 * 0.8 / 2.1, 2.1))
    assert tests["U02"] == pytest.approx((50.0, 1.0))
    assert "U03" not in tests


def test_unit_with_only_excluded_items_has_no_score():
    assert unit_test_scores([ScoredItem("U05", "hard", None)], W) == {}


def test_first_test_sets_mastery_to_test_score():
    new = update_mastery({}, {"U01": (72.0, 1.8)}, 0.6)
    assert new["U01"] == UnitMastery(72.0, 1.8)


def test_later_test_blends_point_six_and_point_four():
    prior = {"U01": UnitMastery(50.0, 2.0), "U02": UnitMastery(30.0, 1.0)}
    new = update_mastery(prior, {"U01": (100.0, 1.3)}, 0.6)
    assert new["U01"].score == pytest.approx(0.6 * 100 + 0.4 * 50)
    assert new["U01"].evidence_weight == pytest.approx(3.3)
    assert new["U02"] == prior["U02"]  # untested: unchanged


def test_cluster_value_weights_by_evidence_and_low_confidence():
    units = [
        {"id": "U01", "cluster_id": "C1"},
        {"id": "U02", "cluster_id": "C1"},
        {"id": "U03", "cluster_id": "C2"},
    ]
    clusters = [{"id": "C1"}, {"id": "C2"}, {"id": "C3"}]
    m = {"U01": UnitMastery(80.0, 3.0), "U02": UnitMastery(40.0, 1.0), "U03": UnitMastery(50.0, 4.0)}
    cv = cluster_values(m, units, clusters)
    assert cv["C1"].value == pytest.approx((80 * 3 + 40 * 1) / 4)
    assert cv["C1"].low_confidence is False  # total weight 4 is not below 4
    assert cv["C2"].value == 50.0
    assert cv["C3"].value is None and cv["C3"].low_confidence is True
    low = cluster_values({"U01": UnitMastery(80.0, 1.8)}, units, clusters)
    assert low["C1"].low_confidence is True


def test_config_matches_spec_weights():
    assert app_config()["difficulty_weights"] == W
    assert len(syllabus()["units"]) == 19
