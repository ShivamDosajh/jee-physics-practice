"""Job generate_variants {unit_id, difficulty, type, count} (spec section 7)."""

from __future__ import annotations

import logging
import random
from typing import Any

import psycopg

from ..config import app_config, syllabus
from ..db import jsonb
from ..llm import LLM, InvalidOutput, Refusal, VariantOut, VariantRequest, get_llm
from ..report import format_number
from ..verify import answers_agree, option_check, option_value, run_sympy_check

log = logging.getLogger(__name__)
DIFFS = ("easy", "medium", "hard")


def pick_seed(cands: list[dict[str, Any]], qtype: str, difficulty: str, rng: random.Random) -> dict[str, Any] | None:
    """Random live question in the unit, preferring pyq, the same type, then the nearest difficulty."""
    if not cands:
        return None

    def key(q: dict[str, Any]) -> tuple[int, int, int]:
        return (
            0 if q["source_kind"] == "pyq" else 1,
            0 if q["type"] == qtype else 1,
            abs(DIFFS.index(q["difficulty"]) - DIFFS.index(difficulty)),
        )

    best = min(key(q) for q in cands)
    return rng.choice([q for q in cands if key(q) == best])


def stated_answer(v: VariantOut) -> str | float:
    return v.correct_option if v.type == "mcq" else float(v.numeric_answer)  # type: ignore[arg-type]


def verify_variant(llm: LLM, v: VariantOut, requested_type: str, requested_difficulty: str) -> dict[str, Any]:
    """Blind solve(s) + SymPy + option checks; returns the `verification` object."""
    stated = stated_answer(v)
    reasons: list[str] = []
    checks: dict[str, Any] = {
        "type_matches": v.type == requested_type,
        "difficulty_matches": v.difficulty == requested_difficulty,
    }
    if not checks["type_matches"]:
        reasons.append(f"asked for {requested_type}, got {v.type}")

    options = [o.model_dump() for o in v.options] if v.options else None
    blind = [llm.blind_solve(v.stem, options, expected=stated).model_dump()]

    sympy_result = None
    if v.check is not None:
        numeric_stated: float | None
        if v.type == "numerical":
            numeric_stated = float(v.numeric_answer)  # type: ignore[arg-type]
        else:
            correct_text = next(o.text for o in v.options or [] if o.id == v.correct_option)
            numeric_stated = option_value(correct_text)
        if numeric_stated is None:
            checks["sympy_comparable"] = False
        else:
            sympy_result = run_sympy_check(v.check.model_dump(), numeric_stated)
            if not sympy_result.get("passed"):
                reasons.append(f"SymPy check failed: {sympy_result.get('error') or 'answer differs by more than 1%'}")
            elif v.type == "mcq" and options:
                opt = option_check(options, v.correct_option or "", sympy_result["computed"])
                checks["options"] = opt
                if not opt["passed"]:
                    reasons.append("options are not clearly separated around the computed value")
    # A purely conceptual question (or an uncheckable one): a second blind solve must agree too.
    if sympy_result is None:
        blind.append(llm.blind_solve(v.stem, options, expected=stated).model_dump())

    agree = [answers_agree(b["answer"], stated, v.tolerance) for b in blind]
    checks["blind_agree"] = agree
    if not all(agree):
        reasons.append("blind solver disagreed with the stated answer")
    passed = not reasons
    return {"blind": blind, "sympy": sympy_result, "checks": checks, "passed": passed, "reasons": reasons}


def run(conn: psycopg.Connection, payload: dict[str, Any], llm: LLM | None = None) -> None:
    unit_id, difficulty, qtype = payload["unit_id"], payload["difficulty"], payload["type"]
    count = int(payload.get("count", 3))
    unit = next(u for u in syllabus()["units"] if u["id"] == unit_id)
    llm = llm or get_llm()
    rng = random.Random()
    cands = conn.execute(
        """select id::text as id, type, difficulty, source_kind, stem, options, correct_option,
                  numeric_answer, solution
           from questions where unit_id = %s and status = 'live'""",
        (unit_id,),
    ).fetchall()
    review = app_config()["require_human_review"]

    for _ in range(count):
        seed = pick_seed(cands, qtype, difficulty, rng)
        if seed is None:
            log.warning("no live seed question in %s", unit_id)
            return
        seed_answer = seed["correct_option"] or format_number(seed["numeric_answer"])
        req = VariantRequest(
            unit_id=unit_id,
            unit_name=unit["name"],
            subtopics=unit["subtopics"],
            difficulty=difficulty,
            type=qtype,
            seed_stem=seed["stem"],
            seed_options=seed["options"],
            seed_answer=seed_answer,
            seed_solution=seed["solution"],
            rng_seed=rng.randrange(2**31),
        )
        try:
            variant = llm.generate_variant(req)
        except (InvalidOutput, Refusal) as exc:
            log.warning("variant for %s discarded: %s", unit_id, exc)
            continue
        verification = verify_variant(llm, variant, qtype, difficulty)
        status = ("in_review" if review else "live") if verification["passed"] else "draft"
        conn.execute(
            """insert into questions (unit_id, subtopic, type, stem, options, correct_option, numeric_answer,
                 tolerance, solution, difficulty, skill, source_kind, seed_question_id, status, verification)
               values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'ai_variant', %s, %s, %s)""",
            (
                unit_id,
                variant.subtopic,
                variant.type,
                variant.stem,
                jsonb([o.model_dump() for o in variant.options]) if variant.options else None,
                variant.correct_option,
                variant.numeric_answer,
                variant.tolerance,
                variant.solution,
                variant.difficulty,
                variant.skill,
                seed["id"],
                status,
                jsonb({**verification, "check": variant.check.model_dump() if variant.check else None}),
            ),
        )
        log.info("variant for %s %s %s: %s", unit_id, difficulty, qtype, status)
