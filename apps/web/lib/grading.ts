/** Pure grading (spec section 4). */

export type Marks = { correct: number; wrong: number; unattempted: number };

export type GradableQuestion =
  | { type: "mcq"; correct_option: string }
  | { type: "numerical"; numeric_answer: number; tolerance: number };

export type Answer = { selected_option: "A" | "B" | "C" | "D" } | { numeric_answer: number };

/** Optional minus sign, digits, and up to 4 decimal places. Nothing else. */
const NUMERIC_RE = /^-?\d+(\.\d{1,4})?$/;

/**
 * Parses a numerical-answer input. Returns null for anything the spec says to reject
 * with a 422 (exponents, "+", commas, spaces, more than 4 decimals, empty).
 */
export function parseNumericInput(raw: unknown): number | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const s = typeof raw === "number" ? numberToPlainString(raw) : raw;
  if (s === null || s.length > 24 || !NUMERIC_RE.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function numberToPlainString(n: number): string | null {
  if (!Number.isFinite(n)) return null;
  const s = String(n);
  return /e/i.test(s) ? null : s;
}

export function isCorrect(q: GradableQuestion, a: Answer): boolean {
  if (q.type === "mcq") {
    return "selected_option" in a && a.selected_option === q.correct_option;
  }
  if (!("numeric_answer" in a)) return false;
  return Math.abs(a.numeric_answer - q.numeric_answer) <= Math.max(q.tolerance, 1e-9);
}

export function grade(q: GradableQuestion, a: Answer, marks: Marks): { is_correct: boolean; marks: number } {
  const ok = isCorrect(q, a);
  return { is_correct: ok, marks: ok ? marks.correct : marks.wrong };
}

/** Sum of item marks; skipped and not-reached items carry 0. */
export function totalScore(items: { marks: number | null }[]): number {
  return items.reduce((s, i) => s + (i.marks ?? 0), 0);
}
