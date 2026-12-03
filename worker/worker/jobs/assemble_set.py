"""Job assemble_set {user_id, source_attempt_id} (spec section 6)."""

from __future__ import annotations

import logging
from typing import Any

import psycopg

from ..allocation import BankQuestion, HistoryItem, allocate, unit_histories
from ..config import app_config, syllabus
from ..db import enqueue, jsonb
from ..mastery import UnitMastery

log = logging.getLogger(__name__)


def load_inputs(conn: psycopg.Connection, user_id: str) -> dict[str, Any]:
    mastery = {
        r["unit_id"]: UnitMastery(r["score"], r["evidence_weight"])
        for r in conn.execute("select unit_id, score, evidence_weight from mastery where user_id = %s", (user_id,))
    }
    sets = conn.execute(
        """select s.id, array_agg(i.question_id::text order by i.position) as qs
           from test_sets s join test_set_items i on i.set_id = s.id
           where s.user_id = %s group by s.id, s.seq order by s.seq desc""",
        (user_id,),
    ).fetchall()
    history_rows = conn.execute(
        """select q.unit_id, ai.is_correct, re.verdict, re.mistake_type, ai.answered_at,
                  dense_rank() over (order by a.finished_at desc, a.id) - 1 as attempt_rank
           from attempts a
           join attempt_items ai on ai.attempt_id = a.id
           join questions q on q.id = ai.question_id
           left join reasoning_entries re on re.attempt_item_id = ai.id
           where a.user_id = %s and a.status <> 'in_progress' and ai.state = 'answered'""",
        (user_id,),
    ).fetchall()
    history = unit_histories(
        [
            HistoryItem(
                unit_id=r["unit_id"],
                attempt_rank=int(r["attempt_rank"]),
                order=int(r["answered_at"].timestamp() * 1000) if r["answered_at"] else 0,
                is_correct=bool(r["is_correct"]),
                verdict=r["verdict"],
                mistake_type=r["mistake_type"],
            )
            for r in history_rows
        ]
    )
    bank = [
        BankQuestion(r["id"], r["unit_id"], r["type"], r["difficulty"], r["skill"], r["source_kind"], r["attempts"])
        for r in conn.execute(
            """select q.id::text as id, q.unit_id, q.type, q.difficulty, q.skill, q.source_kind,
                      coalesce(s.attempts, 0) as attempts
               from questions q left join question_stats s on s.question_id = q.id
               where q.status = 'live' order by q.id"""
        )
    ]
    return {"mastery": mastery, "recent_sets": [r["qs"] for r in sets], "history": history, "bank": bank}


def run(conn: psycopg.Connection, payload: dict[str, Any]) -> None:
    user_id, source = payload["user_id"], payload["source_attempt_id"]
    cfg = app_config()
    # One set per source attempt; serialise per user so seq numbers never clash.
    conn.execute("select pg_advisory_xact_lock(hashtext(%s))", (f"assemble:{user_id}",))
    existing = conn.execute(
        "select id, status from test_sets where user_id = %s and source_attempt_id = %s", (user_id, source)
    ).fetchone()
    if existing and existing["status"] == "ready":
        return
    if existing:  # a failed earlier try: rebuild it in place
        conn.execute("delete from test_set_items where set_id = %s", (existing["id"],))
        set_id = existing["id"]
        conn.execute("update test_sets set status = 'assembling' where id = %s", (set_id,))
    else:
        row = conn.execute(
            """insert into test_sets (user_id, kind, seq, status, source_attempt_id)
               select %s, 'tailored', coalesce(max(seq), 0) + 1, 'assembling', %s
               from test_sets where user_id = %s returning id""",
            (user_id, source, user_id),
        ).fetchone()
        set_id = row["id"]

    inputs = load_inputs(conn, user_id)
    ids, debug = allocate(set_id=str(set_id), units=syllabus()["units"], cfg=cfg, **inputs)

    for req in debug["topups"]:
        enqueue(conn, "generate_variants", req, dedupe=True)

    if len(ids) < cfg["questions_per_test"]:
        log.error("set %s for user %s is short by %s questions", set_id, user_id, debug["gap"])
        conn.execute(
            "update test_sets set status = 'failed', allocation = %s where id = %s", (jsonb(debug), set_id)
        )
        return

    with conn.cursor() as cur:
        cur.executemany(
            "insert into test_set_items (set_id, position, question_id) values (%s, %s, %s)",
            [(set_id, i + 1, q) for i, q in enumerate(ids)],
        )
    conn.execute("update test_sets set status = 'ready', allocation = %s where id = %s", (jsonb(debug), set_id))
    log.info("set %s ready for user %s", set_id, user_id)


def mark_set_failed(conn: psycopg.Connection, payload: dict[str, Any]) -> None:
    """The job failed for good: record a failed set so the student sees it isn't coming."""
    user_id, source = payload.get("user_id"), payload.get("source_attempt_id")
    if not user_id or not source:
        return
    row = conn.execute(
        "select id from test_sets where user_id = %s and source_attempt_id = %s", (user_id, source)
    ).fetchone()
    if row:
        conn.execute("update test_sets set status = 'failed' where id = %s and status <> 'ready'", (row["id"],))
    else:
        conn.execute(
            """insert into test_sets (user_id, kind, seq, status, source_attempt_id)
               select %s, 'tailored', coalesce(max(seq), 0) + 1, 'failed', %s from test_sets where user_id = %s""",
            (user_id, source, user_id),
        )
