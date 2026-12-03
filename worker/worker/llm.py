"""LLM access for the worker: live (Anthropic API) and mock clients with one interface.

Every structured output is validated with Pydantic. Live calls that return invalid JSON are
retried once with the validation error appended (spec section 5); after that the caller decides
what an invalid result means (analysis: verdict 'insufficient'; generation: the variant fails).
"""

from __future__ import annotations

import json
import logging
import random
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal, Protocol, TypeVar

from pydantic import BaseModel, Field, ValidationError, ValidationInfo, field_validator, model_validator

from .config import llm_mode, llm_model, verifier_model

log = logging.getLogger(__name__)

PROMPTS_DIR = Path(__file__).resolve().parent / "prompts"

Verdict = Literal["right", "partial", "wrong", "insufficient"]
MistakeType = Literal[
    "none",
    "concept_gap",
    "wrong_formula",
    "calculation_slip",
    "sign_or_unit_error",
    "misread_question",
    "incomplete",
]


# ---------------------------------------------------------------- schemas


class ReasoningAnalysis(BaseModel):
    method_verdict: Verdict
    mistake_type: MistakeType
    confidence: float = Field(ge=0, le=1)
    note: str = Field(max_length=140)


class ReportReasons(BaseModel):
    reasons: dict[str, str]


class Option(BaseModel):
    id: Literal["A", "B", "C", "D"]
    text: str = Field(min_length=1, max_length=1000)


class Check(BaseModel):
    knowns: dict[str, float]
    equations: list[str] = Field(min_length=1)
    target: str
    units: str = ""


def dollars_balanced(s: str) -> bool:
    """Unescaped `$` signs must pair up (mirrors apps/web/lib/question-schema.ts)."""
    count, i = 0, 0
    while i < len(s):
        if s[i] == "\\":
            i += 2
            continue
        if s[i] == "$":
            count += 1
        i += 1
    return count % 2 == 0


class VariantOut(BaseModel):
    """Generator output. Pass `context={"subtopics": [...]}` to check the subtopic."""

    subtopic: str
    stem: str = Field(min_length=1, max_length=1200)
    options: list[Option] | None
    correct_option: Literal["A", "B", "C", "D"] | None
    numeric_answer: float | None
    tolerance: float = Field(default=0, ge=0)
    solution: str = Field(min_length=1)
    difficulty: Literal["easy", "medium", "hard"]
    skill: Literal["conceptual", "numerical", "graphical", "experimental"]
    check: Check | None = None

    @field_validator("subtopic")
    @classmethod
    def _subtopic_in_unit(cls, v: str, info: ValidationInfo) -> str:
        subs = (info.context or {}).get("subtopics")
        if subs is not None and v not in subs:
            raise ValueError(f"subtopic {v!r} is not in the unit's list")
        return v

    @model_validator(mode="after")
    def _shape(self) -> "VariantOut":
        if self.options is not None:
            ids = sorted(o.id for o in self.options)
            if ids != ["A", "B", "C", "D"]:
                raise ValueError("MCQs need exactly 4 options with ids A-D")
            if len({o.text.strip() for o in self.options}) != 4:
                raise ValueError("MCQ options must be distinct")
            if self.correct_option is None:
                raise ValueError("MCQs need one correct option")
            if self.numeric_answer is not None:
                raise ValueError("MCQs must have numeric_answer null")
        else:
            if self.correct_option is not None:
                raise ValueError("Numerical questions need correct_option null")
            if self.numeric_answer is None:
                raise ValueError("Numerical questions need numeric_answer")
        texts = [self.stem, self.solution] + [o.text for o in self.options or []]
        if not all(dollars_balanced(t) for t in texts):
            raise ValueError("Every $ must be paired")
        return self

    @property
    def type(self) -> Literal["mcq", "numerical"]:
        return "mcq" if self.options is not None else "numerical"


class BlindSolveOut(BaseModel):
    answer: str | float
    working: str
    confidence: float = Field(ge=0, le=1)

    @field_validator("answer", mode="before")
    @classmethod
    def _answer(cls, v: Any) -> Any:
        if isinstance(v, str):
            s = v.strip().upper()
            if s in ("A", "B", "C", "D"):
                return s
            try:
                return float(v.strip())
            except ValueError as exc:
                raise ValueError("answer must be A-D or a number") from exc
        return v


# ---------------------------------------------------------------- inputs


@dataclass(frozen=True)
class AnalysisInput:
    stem: str
    options: list[dict] | None
    correct_answer: str
    solution: str
    student_answer: str
    is_correct: bool
    reasoning_text: str


@dataclass(frozen=True)
class VariantRequest:
    unit_id: str
    unit_name: str
    subtopics: list[str]
    difficulty: str
    type: str  # 'mcq' | 'numerical'
    seed_stem: str
    seed_options: list[dict] | None
    seed_answer: str
    seed_solution: str
    rng_seed: int


class InvalidOutput(Exception):
    """The model's output failed validation twice."""


class Refusal(Exception):
    """The model declined to answer."""


class LLM(Protocol):
    def analyze_reasoning(self, inp: AnalysisInput) -> ReasoningAnalysis: ...
    def report_reasons(self, units: list[dict[str, Any]]) -> dict[str, str]: ...
    def generate_variant(self, req: VariantRequest) -> VariantOut: ...
    def blind_solve(self, stem: str, options: list[dict] | None, expected: str | float | None = None) -> BlindSolveOut: ...


# ---------------------------------------------------------------- prompts


@lru_cache
def load_prompt(name: str) -> str:
    return (PROMPTS_DIR / f"{name}.md").read_text()


def render(name: str, **values: Any) -> str:
    """Fills `{key}` placeholders. Only the given keys are replaced, so JSON braces survive."""
    text = load_prompt(name)
    for key, value in values.items():
        text = text.replace("{" + key + "}", str(value))
    return text


def format_options(options: list[dict] | None) -> str:
    if not options:
        return "none (numerical answer)"
    return "; ".join(f"({o['id']}) {o['text']}" for o in options)


def analysis_prompt(inp: AnalysisInput) -> str:
    return render(
        "analyze_reasoning",
        stem=inp.stem,
        options_or_none=format_options(inp.options),
        correct_answer=inp.correct_answer,
        solution=inp.solution,
        student_answer=inp.student_answer,
        correctness="correct" if inp.is_correct else "incorrect",
        reasoning_text=inp.reasoning_text,
    )


def extract_json(text: str) -> Any:
    """Parses the JSON object in a reply, tolerating code fences or prose around it."""
    fenced = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if fenced:
        text = fenced.group(1)
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end < start:
        raise ValueError("no JSON object in the reply")
    return json.loads(text[start : end + 1])


M = TypeVar("M", bound=BaseModel)


def validate(model: type[M], data: Any, context: dict | None = None) -> M:
    return model.model_validate(data, context=context)


# ---------------------------------------------------------------- mock


def template_reason(unit: dict[str, Any]) -> str:
    """The report's one-line unit reason without an LLM (also the live fallback)."""
    n, correct = unit["questions"], unit["correct"]
    if n == 0:
        return "Not in this test."
    mistake = unit.get("top_mistake")
    tail = f"most common mistake: {mistake.replace('_', ' ')}" if mistake else "no mistakes to report"
    return f"{correct} of {n} correct; {tail}"


class MockLLM:
    """Deterministic, schema-valid outputs (spec section 7, mock mode)."""

    def __init__(self, fail_verify: bool = False) -> None:
        self.fail_verify = fail_verify

    def analyze_reasoning(self, inp: AnalysisInput) -> ReasoningAnalysis:
        text = inp.reasoning_text.strip()
        lower = text.lower()
        if len(text) < 30:
            out = {"method_verdict": "insufficient", "mistake_type": "none", "note": "Too short to judge your method."}
        elif "calculat" in lower or "slip" in lower:
            out = {
                "method_verdict": "partial",
                "mistake_type": "calculation_slip",
                "note": "Right idea; recheck the arithmetic step by step.",
            }
        elif inp.is_correct:
            out = {"method_verdict": "right", "mistake_type": "none", "note": "Clear method that reaches the answer."}
        else:
            out = {
                "method_verdict": "wrong",
                "mistake_type": "concept_gap",
                "note": "Revisit the core concept behind this question.",
            }
        return validate(ReasoningAnalysis, {**out, "confidence": 0.9})

    def report_reasons(self, units: list[dict[str, Any]]) -> dict[str, str]:
        return validate(ReportReasons, {"reasons": {u["id"]: template_reason(u) for u in units}}).reasons

    def generate_variant(self, req: VariantRequest) -> VariantOut:
        rng = random.Random(req.rng_seed)
        a = rng.randint(2, 9)
        t = rng.choice([3, 5, 6, 7, 8, 9])  # t = 2 or 4 would make two options equal
        s = a * t * t / 2
        stem = (
            f"A body starts from rest and moves in a straight line with a uniform acceleration of "
            f"${a}\\ \\text{{m/s}}^2$. How far does it travel in the first ${t}\\ \\text{{s}}$?"
        )
        solution = f"With $u = 0$, $s = \\tfrac12 a t^2 = \\tfrac12 \\times {a} \\times {t}^2 = {s:g}\\ \\text{{m}}$."
        check = {"knowns": {"a": a, "t": t}, "equations": ["s = a*t**2/2"], "target": "s", "units": "m"}
        base = {
            "subtopic": req.subtopics[0],
            "stem": stem,
            "difficulty": req.difficulty,
            "skill": "numerical",
            "check": check,
            "tolerance": 0,
        }
        if req.type == "numerical":
            data = {**base, "options": None, "correct_option": None, "numeric_answer": s, "solution": solution}
        else:
            values = [s, a * t * t, a * t, s / 2]
            labels = ["correct", "forgot the factor 1/2", "used $v = at$ instead of $s$", "an extra factor of 1/2"]
            order = list(range(4))
            rng.shuffle(order)
            ids = ["A", "B", "C", "D"]
            options = [{"id": ids[k], "text": f"${values[i]:g}\\ \\text{{m}}$"} for k, i in enumerate(order)]
            correct = ids[order.index(0)]
            notes = "\n".join(
                f"- ({ids[k]}) {labels[i]}" for k, i in enumerate(order) if i != 0
            )
            data = {
                **base,
                "options": options,
                "correct_option": correct,
                "numeric_answer": None,
                "solution": f"{solution}\n\n{notes}",
            }
        return validate(VariantOut, data, {"subtopics": req.subtopics})

    def blind_solve(self, stem: str, options: list[dict] | None, expected: str | float | None = None) -> BlindSolveOut:
        answer: str | float
        if expected is None:
            answer = "A" if options else 0.0
        elif self.fail_verify:
            if isinstance(expected, str):
                answer = "B" if expected == "A" else "A"
            else:
                answer = float(expected) * 2 + 1
        else:
            answer = expected
        return validate(BlindSolveOut, {"answer": answer, "working": "Mock solve.", "confidence": 0.9})


# ---------------------------------------------------------------- live


class LiveLLM:
    """Anthropic API client. The SDK retries rate limits, overloads and connection errors itself."""

    def __init__(self) -> None:
        import anthropic

        self.client = anthropic.Anthropic(max_retries=4, timeout=300.0)
        self.model = llm_model()
        self.verifier = verifier_model()

    def _complete(self, model: str, prompt: str) -> str:
        response = self.client.messages.create(
            model=model,
            max_tokens=16000,
            messages=[{"role": "user", "content": prompt}],
        )
        if response.stop_reason == "refusal":
            raise Refusal(f"{model} declined the request")
        return "".join(block.text for block in response.content if block.type == "text")

    def _structured(self, model: str, prompt: str, schema: type[M], context: dict | None = None) -> M:
        reply = self._complete(model, prompt)
        try:
            return validate(schema, extract_json(reply), context)
        except (ValueError, ValidationError) as first:
            log.warning("invalid %s output, retrying once: %s", schema.__name__, first)
            retry = (
                f"{prompt}\n\nYour previous reply was:\n{reply[:4000]}\n\n"
                f"It failed validation with this error:\n{first}\n\nReturn corrected JSON only."
            )
            reply = self._complete(model, retry)
            try:
                return validate(schema, extract_json(reply), context)
            except (ValueError, ValidationError) as second:
                raise InvalidOutput(str(second)) from second

    def analyze_reasoning(self, inp: AnalysisInput) -> ReasoningAnalysis:
        return self._structured(self.model, analysis_prompt(inp), ReasoningAnalysis)

    def report_reasons(self, units: list[dict[str, Any]]) -> dict[str, str]:
        tested = [u for u in units if u["questions"] > 0]
        reasons = {u["id"]: template_reason(u) for u in units}
        if not tested:
            return reasons
        prompt = render("report_text", units_json=json.dumps(tested, indent=1))
        try:
            out = self._structured(self.model, prompt, ReportReasons)
        except (InvalidOutput, Refusal) as exc:
            log.warning("report text fell back to templates: %s", exc)
            return reasons
        for u in tested:
            text = out.reasons.get(u["id"], "").strip()
            if text:
                reasons[u["id"]] = text[:200]
        return reasons

    def generate_variant(self, req: VariantRequest) -> VariantOut:
        prompt = render(
            "generate_variant",
            seed_stem=req.seed_stem,
            seed_options=format_options(req.seed_options),
            seed_answer=req.seed_answer,
            seed_solution=req.seed_solution,
            unit_name=req.unit_name,
            subtopic_list=json.dumps(req.subtopics),
            difficulty=req.difficulty,
            type=req.type,
        )
        return self._structured(self.model, prompt, VariantOut, {"subtopics": req.subtopics})

    def blind_solve(self, stem: str, options: list[dict] | None, expected: str | float | None = None) -> BlindSolveOut:
        # `expected` is only for the mock; the verifier never sees the answer.
        prompt = render("blind_solve", stem=stem, options_or_none=format_options(options))
        return self._structured(self.verifier, prompt, BlindSolveOut)


def get_llm() -> LLM:
    import os

    if llm_mode() == "live":
        return LiveLLM()
    return MockLLM(fail_verify=os.environ.get("MOCK_FAIL_VERIFY") == "1")
