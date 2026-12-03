"""Runs the generate_variants job against the local database (skipped when it is not running)."""

import pytest

from worker.jobs import generate_variants
from worker.llm import MockLLM

psycopg = pytest.importorskip("psycopg")


@pytest.fixture
def conn():
    from worker.db import connect

    try:
        c = connect()
    except psycopg.OperationalError:
        pytest.skip("local database not running")
    yield c
    c.rollback()  # everything the test wrote is discarded
    c.close()


@pytest.mark.parametrize("qtype", ["mcq", "numerical"])
def test_mock_variants_reach_review(conn, qtype):
    generate_variants.run(conn, {"unit_id": "U02", "difficulty": "medium", "type": qtype, "count": 3}, llm=MockLLM())
    rows = conn.execute(
        """select status, type, source_kind, seed_question_id, verification from questions
           where source_kind = 'ai_variant' and unit_id = 'U02' and created_at = now()"""
    ).fetchall()
    assert len(rows) == 3
    for r in rows:
        assert (r["status"], r["type"], r["source_kind"]) == ("in_review", qtype, "ai_variant")
        assert r["seed_question_id"] is not None
        v = r["verification"]
        assert v["passed"] is True and v["sympy"]["passed"] is True and v["reasons"] == []


def test_failed_verification_stays_draft(conn):
    generate_variants.run(
        conn, {"unit_id": "U05", "difficulty": "easy", "type": "mcq", "count": 2}, llm=MockLLM(fail_verify=True)
    )
    rows = conn.execute(
        "select status, verification from questions where source_kind = 'ai_variant' and unit_id = 'U05' and created_at = now()"
    ).fetchall()
    assert [r["status"] for r in rows] == ["draft", "draft"]
    assert all("blind solver disagreed" in " ".join(r["verification"]["reasons"]) for r in rows)
