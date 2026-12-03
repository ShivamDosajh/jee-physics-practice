import pytest

from worker.verify import (
    UnsafeExpression,
    answers_agree,
    check_expression,
    option_check,
    option_value,
    run_sympy_check,
    sympy_check,
)

KINEMATICS = {"knowns": {"a": 4, "t": 5}, "equations": ["s = a*t^2/2"], "target": "s", "units": "m"}


def test_sympy_pass_and_fail():
    assert sympy_check(KINEMATICS, 50)["passed"] is True
    assert sympy_check(KINEMATICS, 50.4)["passed"] is True  # within 1%
    res = sympy_check(KINEMATICS, 52)
    assert res["passed"] is False and res["computed"] == pytest.approx(50)


def test_sympy_system_and_closest_root():
    check = {"knowns": {"u": 20, "g": 10}, "equations": ["v = u - g*t", "v = 0", "h = u*t - g*t^2/2"], "target": "h"}
    assert sympy_check(check, 20)["passed"]
    quad = {"knowns": {}, "equations": ["x^2 = 9"], "target": "x"}
    assert sympy_check(quad, -3)["passed"] and sympy_check(quad, 3)["passed"]
    trig = {"knowns": {"u": 20, "th": 0.5235987756}, "equations": ["R = u^2*sin(2*th)/10"], "target": "R"}
    assert sympy_check(trig, 34.64)["passed"]


@pytest.mark.parametrize(
    "bad",
    [
        "__import__('os').system('ls')",
        "lambda: 1",
        "x = __class__",
        "eval(1)",
        "x = open(1)",
        "x = 'a'",
        "x = y[0]",
        "x = y; import os",
        "x = 2x",
    ],
)
def test_allowlist_rejects(bad):
    with pytest.raises(UnsafeExpression):
        check_expression(bad)
    eq = bad if "=" in bad else f"x = {bad}"
    res = sympy_check({"knowns": {}, "equations": [eq], "target": "x"}, 1)
    assert res["passed"] is False


def test_allowlist_accepts_physics():
    assert set(check_expression("F = m*a + k*sqrt(x^2) - exp(-t/tau)*cos(w*t)")) == {"F", "m", "a", "k", "x", "t", "tau", "w"}


def test_subprocess_runs_and_rejects():
    assert run_sympy_check(KINEMATICS, 50)["passed"] is True
    assert run_sympy_check({"knowns": {}, "equations": ["x = __import__('os')"], "target": "x"}, 1)["rejected"]


def test_subprocess_timeout():
    res = run_sympy_check(KINEMATICS, 50, timeout=0.001)
    assert res["passed"] is False and "timed out" in res["error"]


def test_option_values():
    assert option_value("$12.5\\ \\text{m}$") == 12.5
    assert option_value("$3 \\times 10^{4}$ N") == 30000
    assert option_value("$-4$") == -4
    assert option_value("$\\frac{mg}{2}$") is None
    assert option_value("It doubles") is None


def opts(*texts):
    return [{"id": i, "text": t} for i, t in zip("ABCD", texts)]


def test_option_distinctness():
    good = opts("$50$ m", "$100$ m", "$20$ m", "$25$ m")
    assert option_check(good, "A", 50.0)["passed"]
    assert not option_check(good, "B", 50.0)["passed"]  # the close option is not the correct one
    near = opts("$50$ m", "$50.5$ m", "$20$ m", "$25$ m")  # 1% apart: not distinct
    assert not option_check(near, "A", 50.0)["passed"]
    symbolic = opts("$mg$", "$2mg$", "$mg/2$", "zero")
    assert option_check(symbolic, "A", 1.0) == {"applies": False, "passed": True}


def test_answers_agree():
    assert answers_agree("b", "B", 0)
    assert not answers_agree("A", "B", 0)
    assert answers_agree(100.9, 100.0, 0)
    assert not answers_agree(102.0, 100.0, 0)
    assert answers_agree(102.0, 100.0, 2.5)
