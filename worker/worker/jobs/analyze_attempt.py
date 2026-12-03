"""Job analyze_attempt {attempt_id} (spec section 5)."""

from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import psycopg

from ..config import app_config, syllabus
from ..db import enqueue, jsonb
from ..llm import AnalysisInput, InvalidOutput, LLM, Refusal, get_llm
from ..mastery import UnitMastery
from ..report import ItemRecord, build_report, correct_answer, has_explanation, student_answer

log = logging.getLogger(__name__)

MAX_PARALLEL = 5


def before(conn: psycopg.Connection, payload: dict[str, Any]) -> None:
    """Runs outside the job's transaction so the status is visible while the job runs."""
    conn.execute(
        "update attempts set analysis_status = 'running' where id = %s and analysis_status <> 'done'",
        (payload["attempt_id"],),
    )


def load_items(conn: psycopg.Connection, attempt_id: str) -> list[dict[str, Any]]:
    return conn.execute(
        """select ai.id as item_id, ai.position, ai.question_id::text as question_id, ai.state,
                  ai.selected_option, ai.numeric_answer, ai.is_correct, ai.marks, ai.time_spent_ms,
                  q.unit_id, q.type, q.difficulty, q.stem, q.options, q.correct_option,
                  q.numeric_answer as correct_numeric, q.solution, re.text as reasoning_text
           from attempt_items ai
           join questions q on q.id = ai.question_id
           left join reasoning_entries re on re.attempt_item_id = ai.id
           where ai.attempt_id = %s order by ai.position""",
        (attempt_id,),
    ).fetchall()


def to_record(r: dict[str, Any]) -> ItemRecord:
    return ItemRecord(
        position=r["position"],
        question_id=r["question_id"],
        unit_id=r["unit_id"],
        type=r["type"],
        difficulty=r["difficulty"],
        stem=r["stem"],
        options=r["options"],
        correct_option=r["correct_option"],
        correct_numeric=r["correct_numeric"],
        solution=r["solution"],
        state=r["state"],
        selected_option=r["selected_option"],
        numeric_answer=r["numeric_answer"],
        is_correct=r["is_correct"],
        marks=r["marks"],
        time_ms=int(r["time_spent_ms"]),
        reasoning_text=r["reasoning_text"],
    )


def analyse_one(llm: LLM, rec: ItemRecord, threshold: float) -> dict[str, Any]:
    """One reasoning analysis. Invalid output (after one retry) or low confidence -> insufficient."""
    inp = AnalysisInput(
        stem=rec.stem,
        options=rec.options,
        correct_answer=correct_answer(rec),
        solution=rec.solution,
        student_answer=student_answer(rec) or "",
        is_correct=bool(rec.is_correct),
        reasoning_text=rec.reasoning_text or "",
    )
    try:
        out = llm.analyze_reasoning(inp)
    except (InvalidOutput, Refusal) as exc:
        log.warning("analysis of item %s unusable: %s", rec.position, exc)
        return {"analysis": {"error": str(exc)[:500]}, "verdict": "insufficient", "mistake_type": None,
                "confidence": None, "note": None}
    raw = out.model_dump()
    verdict = out.method_verdict if out.confidence >= threshold else "insufficient"
    return {"analysis": raw, "verdict": verdict, "mistake_type": out.mistake_type,
            "confidence": out.confidence, "note": out.note}


def run(conn: psycopg.Connection, payload: dict[str, Any], llm: LLM | None = None) -> None:
    attempt_id = payload["attempt_id"]
    cfg = app_config()
    syl = syllabus()
    attempt = conn.execute(
        """select a.id, a.user_id, a.status, a.elapsed_ms, a.analysis_status, s.seq, s.kind
           from attempts a join test_sets s on s.id = a.set_id where a.id = %s for update of a""",
        (attempt_id,),
    ).fetchone()
    if not attempt:
        log.warning("attempt %s no longer exists; nothing to analyse", attempt_id)
        return
    if attempt["status"] == "in_progress":
        raise RuntimeError(f"attempt {attempt_id} is still in progress")
    if conn.execute("select 1 from reports where attempt_id = %s", (attempt_id,)).fetchone():
        conn.execute("update attempts set analysis_status = 'done' where id = %s", (attempt_id,))
        return  # already analysed (a retried job)

    rows = load_items(conn, attempt_id)
    records = {r["item_id"]: to_record(r) for r in rows}

    # 1. Reasoning analysis, at most 5 calls in parallel.
    llm = llm or get_llm()
    todo = [(iid, rec) for iid, rec in records.items() if rec.state == "answered" and has_explanation(rec.reasoning_text)]
    threshold = cfg["analysis_confidence_threshold"]
    with ThreadPoolExecutor(max_workers=MAX_PARALLEL) as pool:
        results = list(pool.map(lambda pair: analyse_one(llm, pair[1], threshold), todo))
    for (iid, rec), res in zip(todo, results):
        conn.execute(
            """update reasoning_entries set analysis = %s, verdict = %s, mistake_type = %s, confidence = %s,
                 note = %s, analyzed_at = now() where attempt_item_id = %s""",
            (jsonb(res["analysis"]), res["verdict"], res["mistake_type"], res["confidence"], res["note"], iid),
        )
        records[iid] = ItemRecord(
            **{**rec.__dict__, "verdict": res["verdict"], "mistake_type": res["mistake_type"], "note": res["note"]}
        )

    # 2. Evidence, mastery and the report.
    user_id = attempt["user_id"]
    prior = {
        r["unit_id"]: UnitMastery(float(r["score"]), float(r["evidence_weight"]))
        for r in conn.execute("select unit_id, score, evidence_weight from mastery where user_id = %s", (user_id,))
    }
    report, new, tests = build_report(
        attempt_id=str(attempt_id),
        status=attempt["status"],
        elapsed_ms=attempt["elapsed_ms"],
        set_seq=attempt["seq"],
        kind=attempt["kind"],
        items=list(records.values()),
        prior=prior,
        syllabus=syl,
        cfg=cfg,
        reasons_fn=llm.report_reasons,
    )

    for unit_id, (test_score, _weight) in tests.items():
        m = new[unit_id]
        conn.execute(
            """insert into mastery (user_id, unit_id, score, evidence_weight, updated_at)
               values (%s, %s, %s, %s, now())
               on conflict (user_id, unit_id) do update
                 set score = excluded.score, evidence_weight = excluded.evidence_weight, updated_at = now()""",
            (user_id, unit_id, m.score, m.evidence_weight),
        )
        conn.execute(
            """insert into mastery_history (user_id, unit_id, attempt_id, test_score, new_score)
               values (%s, %s, %s, %s, %s) on conflict do nothing""",
            (user_id, unit_id, attempt_id, test_score, m.score),
        )

    # 3. Question stats for every answered item.
    for rec in records.values():
        if rec.state != "answered":
            continue
        option_key = rec.selected_option if rec.type == "mcq" and rec.selected_option else None
        conn.execute(
            """insert into question_stats (question_id, attempts, correct, total_time_ms, option_counts)
               values (%(q)s, 1, %(c)s, %(t)s, case when %(o)s::text is null then '{}'::jsonb
                                                    else jsonb_build_object(%(o)s::text, 1) end)
               on conflict (question_id) do update set
                 attempts = question_stats.attempts + 1,
                 correct = question_stats.correct + excluded.correct,
                 total_time_ms = question_stats.total_time_ms + excluded.total_time_ms,
                 option_counts = case when %(o)s::text is null then question_stats.option_counts
                   else jsonb_set(question_stats.option_counts, array[%(o)s::text],
                     to_jsonb(coalesce((question_stats.option_counts ->> %(o)s::text)::int, 0) + 1)) end""",
            {"q": rec.question_id, "c": 1 if rec.is_correct else 0, "t": rec.time_ms, "o": option_key},
        )

    # 4. Store the report and queue the next set.
    conn.execute("insert into reports (attempt_id, json) values (%s, %s)", (attempt_id, jsonb(report)))
    conn.execute("update attempts set analysis_status = 'done' where id = %s", (attempt_id,))
    enqueue(conn, "assemble_set", {"user_id": str(user_id), "source_attempt_id": str(attempt_id)}, dedupe=True)
    log.info("attempt %s analysed: score %s", attempt_id, report["headline"]["score"])
