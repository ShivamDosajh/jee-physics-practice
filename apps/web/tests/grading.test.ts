import { describe, expect, it } from "vitest";
import { grade, isCorrect, parseNumericInput, totalScore } from "@/lib/grading";

const marks = { correct: 4, wrong: -1, unattempted: 0 };

describe("MCQ grading", () => {
  it("is correct only when the selected option matches", () => {
    expect(grade({ type: "mcq", correct_option: "B" }, { selected_option: "B" }, marks)).toEqual({ is_correct: true, marks: 4 });
    expect(grade({ type: "mcq", correct_option: "B" }, { selected_option: "C" }, marks)).toEqual({ is_correct: false, marks: -1 });
  });
  it("treats a numeric answer to an MCQ as wrong", () => {
    expect(isCorrect({ type: "mcq", correct_option: "A" }, { numeric_answer: 1 })).toBe(false);
  });
});

describe("numerical grading", () => {
  const q = { type: "numerical" as const, numeric_answer: 3.32, tolerance: 0.001 };
  it("accepts answers within the tolerance", () => {
    expect(isCorrect(q, { numeric_answer: 3.32 })).toBe(true);
    expect(isCorrect(q, { numeric_answer: 3.3205 })).toBe(true);
    expect(isCorrect(q, { numeric_answer: 3.322 })).toBe(false);
  });
  it("uses max(tolerance, 1e-9) so integer answers with tolerance 0 match exactly", () => {
    const iq = { type: "numerical" as const, numeric_answer: 24, tolerance: 0 };
    expect(isCorrect(iq, { numeric_answer: 24 })).toBe(true);
    expect(isCorrect(iq, { numeric_answer: 24.0001 })).toBe(false);
    expect(isCorrect({ type: "numerical", numeric_answer: 0.3, tolerance: 0 }, { numeric_answer: 0.1 + 0.2 })).toBe(true);
  });
  it("scores +4 / -1", () => {
    expect(grade(q, { numeric_answer: 3.32 }, marks).marks).toBe(4);
    expect(grade(q, { numeric_answer: 1 }, marks).marks).toBe(-1);
  });
});

describe("numeric input validation (invalid input → 422)", () => {
  it.each(["5", "-5", "0.5", "12.3456", "-0.0001", "100000"])("accepts %s", (s) => {
    expect(parseNumericInput(s)).toBe(Number(s));
  });
  it.each(["", " 5", "5 ", "+5", "1e3", "1.23456", ".5", "5.", "1,000", "--5", "abc", "0x10", "Infinity", "NaN"])(
    "rejects %j",
    (s) => {
      expect(parseNumericInput(s)).toBeNull();
    },
  );
  it("accepts plain JSON numbers but rejects exponent forms and non-numbers", () => {
    expect(parseNumericInput(12.5)).toBe(12.5);
    expect(parseNumericInput(1e21)).toBeNull();
    expect(parseNumericInput(1.23456)).toBeNull();
    expect(parseNumericInput(null)).toBeNull();
    expect(parseNumericInput({})).toBeNull();
  });
});

describe("totalScore", () => {
  it("sums marks; skipped and not-reached count 0; max is 120", () => {
    expect(totalScore([{ marks: 4 }, { marks: -1 }, { marks: null }])).toBe(3);
    expect(totalScore(Array.from({ length: 30 }, () => ({ marks: 4 })))).toBe(120);
  });
});
