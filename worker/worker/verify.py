"""Answer verification for generated variants (spec section 7). Pure, apart from the subprocess
wrapper that runs the SymPy check with a time limit.

Run as `python -m worker.verify` it reads {"check": ..., "stated": ...} JSON on stdin and prints
the result JSON; `run_sympy_check` uses that so a pathological expression cannot hang the worker.
"""

from __future__ import annotations

import json
import keyword
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

ALLOWED_CHARS = re.compile(r"^[A-Za-z0-9_+\-*/^().,= ]*$")
IDENT = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
FUNCTIONS = ("sin", "cos", "tan", "asin", "acos", "atan", "sqrt", "exp", "log", "pi")
TIMEOUT_S = 5.0
WORKER_DIR = Path(__file__).resolve().parents[1]


class UnsafeExpression(ValueError):
    pass


def check_expression(expr: str) -> list[str]:
    """Allow-list check before parsing. Returns the symbol names used; raises UnsafeExpression."""
    if not ALLOWED_CHARS.match(expr):
        raise UnsafeExpression(f"disallowed characters in {expr!r}")
    symbols: list[str] = []
    for m in IDENT.finditer(expr):
        name = m.group(0)
        if "__" in name or name.startswith("_") or keyword.iskeyword(name):
            raise UnsafeExpression(f"disallowed name {name!r}")
        called = expr[m.end() :].lstrip().startswith("(")
        if name in FUNCTIONS:
            continue
        if called:
            raise UnsafeExpression(f"function {name!r} is not allowed")
        if m.start() > 0 and expr[m.start() - 1].isdigit():
            raise UnsafeExpression(f"number followed by a name in {expr!r}")  # e.g. 1e5 or 2x: be explicit
        symbols.append(name)
    return symbols


def _parse(expr: str, names: set[str]):
    import sympy
    from sympy.parsing.sympy_parser import parse_expr, standard_transformations

    local = {n: sympy.Symbol(n) for n in names}
    local.update({f: getattr(sympy, f) for f in FUNCTIONS})
    global_dict = {
        "Integer": sympy.Integer,
        "Float": sympy.Float,
        "Rational": sympy.Rational,
        "Symbol": sympy.Symbol,
    }
    return parse_expr(expr.replace("^", "**"), local_dict=local, global_dict=global_dict, transformations=standard_transformations)


def sympy_check(check: dict[str, Any], stated: float) -> dict[str, Any]:
    """Solves the check block for its target; passes if a real solution is within 1% of `stated`."""
    import sympy

    try:
        equations = list(check["equations"])
        target = str(check["target"])
        knowns = {str(k): float(v) for k, v in check["knowns"].items()}
        names: set[str] = {target, *knowns}
        for name in [target, *knowns]:
            check_expression(name)
        for eq in equations:
            if eq.count("=") != 1:
                raise UnsafeExpression(f"equation needs exactly one '=': {eq!r}")
            names.update(check_expression(eq))
        exprs = []
        for eq in equations:
            lhs, rhs = eq.split("=")
            exprs.append(_parse(lhs, names) - _parse(rhs, names))
    except UnsafeExpression as exc:
        return {"passed": False, "error": str(exc), "rejected": True}
    except Exception as exc:  # noqa: BLE001 - any parse failure fails the check
        return {"passed": False, "error": f"parse error: {exc}"}

    subs = {sympy.Symbol(k): v for k, v in knowns.items()}
    exprs = [e.subs(subs) for e in exprs]
    unknowns = sorted({s for e in exprs for s in e.free_symbols}, key=str)
    tsym = sympy.Symbol(target)
    if tsym not in unknowns:
        return {"passed": False, "error": "target does not appear in the equations"}
    try:
        solutions = sympy.solve(exprs, unknowns, dict=True)
    except Exception as exc:  # noqa: BLE001
        return {"passed": False, "error": f"solve error: {exc}"}
    values = []
    for sol in solutions:
        v = sol.get(tsym)
        if v is None:
            continue
        v = complex(sympy.N(v))
        if abs(v.imag) < 1e-9:
            values.append(v.real)
    if not values:
        return {"passed": False, "error": "no real solution for the target"}
    computed = min(values, key=lambda v: abs(v - stated))
    return {"passed": within(computed, stated, 0.01), "computed": computed, "stated": stated}


def within(a: float, b: float, rel: float) -> bool:
    if b == 0:
        return abs(a) <= 1e-9
    return abs(a - b) <= rel * abs(b)


def run_sympy_check(check: dict[str, Any], stated: float, timeout: float = TIMEOUT_S) -> dict[str, Any]:
    """`sympy_check` in a subprocess with a time limit."""
    # Reject before spawning; the child checks again.
    try:
        for eq in check.get("equations", []):
            check_expression(str(eq))
        check_expression(str(check.get("target", "")))
    except UnsafeExpression as exc:
        return {"passed": False, "error": str(exc), "rejected": True}
    try:
        proc = subprocess.run(
            [sys.executable, "-m", "worker.verify"],
            input=json.dumps({"check": check, "stated": stated}),
            capture_output=True,
            text=True,
            timeout=timeout,
            cwd=WORKER_DIR,
        )
    except subprocess.TimeoutExpired:
        return {"passed": False, "error": f"timed out after {timeout:g} s"}
    if proc.returncode != 0:
        return {"passed": False, "error": f"checker crashed: {proc.stderr.strip()[-300:]}"}
    return json.loads(proc.stdout)


# ---------------------------------------------------------------- options

NUMBER = re.compile(r"-?\d+(?:\.\d+)?")


def option_value(text: str) -> float | None:
    """The number an option states, e.g. '$12.5\\ \\text{m}$' -> 12.5, '$3 \\times 10^{4}$' -> 30000."""
    t = re.sub(r"\\text\{[^}]*\}|\\mathrm\{[^}]*\}", " ", text)
    t = t.replace("$", " ").replace("\\,", " ").replace("\\ ", " ").replace("{,}", "")
    m = re.search(r"(-?\d+(?:\.\d+)?)\s*\\times\s*10\^\{?(-?\d+)\}?", t)
    if m:
        return float(m.group(1)) * 10 ** int(m.group(2))
    nums = NUMBER.findall(t)
    if len(nums) != 1:
        return None
    rest = NUMBER.sub("", t)
    if re.search(r"[A-Za-z]{2,}|\\frac|\\sqrt|/|\^", rest.replace("\\text", "")):
        return None  # symbolic option (e.g. a formula), not a plain number
    return float(nums[0])


def option_check(options: list[dict], correct_option: str, computed: float) -> dict[str, Any]:
    """For numeric MCQs: exactly one option within 1% of `computed` (the correct one), and every
    other option more than 2% away. Non-numeric option sets are skipped."""
    values = {o["id"]: option_value(o["text"]) for o in options}
    if any(v is None for v in values.values()):
        return {"applies": False, "passed": True}
    close = [k for k, v in values.items() if within(v, computed, 0.01)]  # type: ignore[arg-type]
    far = all(not within(v, computed, 0.02) for k, v in values.items() if k not in close)  # type: ignore[arg-type]
    passed = close == [correct_option] and far
    return {"applies": True, "passed": passed, "values": values, "close": close}


def answers_agree(blind: str | float, stated: str | float, tolerance: float) -> bool:
    """Blind answer matches: same option letter, or numbers within max(tolerance, 1%)."""
    if isinstance(stated, str) or isinstance(blind, str):
        return str(blind).strip().upper() == str(stated).strip().upper()
    return abs(float(blind) - float(stated)) <= max(tolerance, 0.01 * abs(float(stated)), 1e-9)


if __name__ == "__main__":
    data = json.loads(sys.stdin.read())
    print(json.dumps(sympy_check(data["check"], float(data["stated"]))))
