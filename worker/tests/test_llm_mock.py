import pytest
from pydantic import ValidationError

from worker.config import syllabus
from worker.llm import (
    AnalysisInput,
    BlindSolveOut,
    MockLLM,
    ReasoningAnalysis,
    VariantOut,
    VariantRequest,
    analysis_prompt,
    extract_json,
)


def inp(text: str, correct: bool = True) -> AnalysisInput:
    return AnalysisInput("stem $x$", None, "5", "sol", "5" if correct else "4", correct, text)


def test_mock_analysis_rules():
    llm = MockLLM()
    assert llm.analyze_reasoning(inp("v = u + at")).method_verdict == "insufficient"
    slip = llm.analyze_reasoning(inp("I used v^2 = u^2 + 2as but made a calculation slip", False))
    assert (slip.method_verdict, slip.mistake_type) == ("partial", "calculation_slip")
    right = llm.analyze_reasoning(inp("Energy conservation: mgh = mv^2/2, so v = sqrt(2gh)"))
    assert (right.method_verdict, right.mistake_type) == ("right", "none")
    wrong = llm.analyze_reasoning(inp("Energy conservation: mgh = mv^2/2, so v = sqrt(2gh)", False))
    assert (wrong.method_verdict, wrong.mistake_type) == ("wrong", "concept_gap")
    for out in (slip, right, wrong):
        assert out.confidence == 0.9
        ReasoningAnalysis.model_validate(out.model_dump())


def test_mock_report_reasons_template():
    reasons = MockLLM().report_reasons(
        [
            {"id": "U01", "questions": 4, "correct": 3, "top_mistake": "calculation_slip"},
            {"id": "U02", "questions": 0, "correct": 0, "top_mistake": None},
        ]
    )
    assert reasons["U01"] == "3 of 4 correct; most common mistake: calculation slip"
    assert reasons["U02"] == "Not in this test."


@pytest.mark.parametrize("qtype", ["mcq", "numerical"])
@pytest.mark.parametrize("unit", ["U02", "U13", "U19"])
def test_mock_variant_validates(qtype, unit):
    u = next(x for x in syllabus()["units"] if x["id"] == unit)
    req = VariantRequest(unit, u["name"], u["subtopics"], "medium", qtype, "s", None, "1", "sol", rng_seed=7)
    v = MockLLM().generate_variant(req)
    assert v.type == qtype
    assert v.check is not None
    VariantOut.model_validate(v.model_dump(), context={"subtopics": u["subtopics"]})
    assert MockLLM().generate_variant(req) == v  # deterministic


def test_mock_blind_solve_agrees_unless_failing():
    assert MockLLM().blind_solve("q", None, expected=12.0).answer == 12.0
    assert MockLLM().blind_solve("q", [{}], expected="C").answer == "C"
    assert MockLLM(fail_verify=True).blind_solve("q", [{}], expected="A").answer == "B"
    assert MockLLM(fail_verify=True).blind_solve("q", None, expected=12.0).answer != 12.0


def test_schemas_reject_bad_output():
    with pytest.raises(ValidationError):
        ReasoningAnalysis.model_validate({"method_verdict": "ok", "mistake_type": "none", "confidence": 1, "note": ""})
    with pytest.raises(ValidationError):
        ReasoningAnalysis.model_validate(
            {"method_verdict": "right", "mistake_type": "none", "confidence": 1.2, "note": "x"}
        )
    with pytest.raises(ValidationError):
        ReasoningAnalysis.model_validate(
            {"method_verdict": "right", "mistake_type": "none", "confidence": 0.9, "note": "x" * 141}
        )
    with pytest.raises(ValidationError):
        BlindSolveOut.model_validate({"answer": "E", "working": "", "confidence": 0.5})
    base = {
        "subtopic": "Kinematics?",
        "stem": "q",
        "options": None,
        "correct_option": None,
        "numeric_answer": 3,
        "solution": "s",
        "difficulty": "easy",
        "skill": "numerical",
    }
    with pytest.raises(ValidationError, match="subtopic"):
        VariantOut.model_validate(base, context={"subtopics": ["Projectile motion"]})
    with pytest.raises(ValidationError, match="paired"):
        VariantOut.model_validate({**base, "subtopic": "Projectile motion", "stem": "cost $5"})
    opts = [{"id": i, "text": "same"} for i in "ABCD"]
    with pytest.raises(ValidationError, match="distinct"):
        VariantOut.model_validate({**base, "options": opts, "correct_option": "A", "numeric_answer": None})


def test_extract_json_tolerates_fences_and_prose():
    assert extract_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert extract_json('Here you go: {"a": {"b": 2}} done') == {"a": {"b": 2}}
    with pytest.raises(ValueError):
        extract_json("no json")


def test_analysis_prompt_fills_every_placeholder():
    text = analysis_prompt(inp("my explanation here"))
    assert "{stem}" not in text and "{reasoning_text}" not in text and "{correctness}" not in text
    assert "<<<STUDENT_EXPLANATION\nmy explanation here\nSTUDENT_EXPLANATION>>>" in text
    assert '"method_verdict"' in text
