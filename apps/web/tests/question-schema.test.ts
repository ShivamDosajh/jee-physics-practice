import { describe, expect, it } from "vitest";
import { dollarsBalanced, questionImportSchema, validateQuestionFile } from "@/lib/question-schema";

const base = {
  external_id: "t-1",
  unit_id: "U05",
  subtopic: "Moment of inertia",
  type: "mcq" as const,
  stem: "Rod of mass $M$",
  options: [
    { id: "A", text: "1" },
    { id: "B", text: "2" },
    { id: "C", text: "3" },
    { id: "D", text: "4" },
  ],
  correct_option: "B",
  numeric_answer: null,
  tolerance: 0,
  solution: "Because.",
  difficulty: "medium",
  skill: "conceptual",
  source_kind: "pyq",
  source_year: 2025,
  source_shift: "22 Jan, shift 1",
  figure_url: null,
};

describe("question import schema", () => {
  it("accepts the spec example shape", () => {
    expect(questionImportSchema.safeParse(base).success).toBe(true);
  });
  it("rejects an MCQ with 3 options or duplicate ids", () => {
    expect(questionImportSchema.safeParse({ ...base, options: base.options.slice(0, 3) }).success).toBe(false);
    const dup = [...base.options.slice(0, 3), { id: "A", text: "5" }];
    expect(questionImportSchema.safeParse({ ...base, options: dup }).success).toBe(false);
  });
  it("rejects an MCQ without a correct option", () => {
    expect(questionImportSchema.safeParse({ ...base, correct_option: null }).success).toBe(false);
  });
  it("requires numerical questions to have options null and a numeric answer", () => {
    const n = { ...base, type: "numerical", options: null, correct_option: null, numeric_answer: 5 };
    expect(questionImportSchema.safeParse(n).success).toBe(true);
    expect(questionImportSchema.safeParse({ ...n, numeric_answer: null }).success).toBe(false);
    expect(questionImportSchema.safeParse({ ...n, options: base.options }).success).toBe(false);
  });
  it("rejects unknown subtopics and unpaired dollars", () => {
    expect(questionImportSchema.safeParse({ ...base, subtopic: "Made up" }).success).toBe(false);
    expect(questionImportSchema.safeParse({ ...base, stem: "Mass $M" }).success).toBe(false);
  });
  it("rejects duplicate external_ids in one file", () => {
    const res = validateQuestionFile([base, base]);
    expect(res.ok).toBe(false);
  });
  it("counts escaped dollars as literal", () => {
    expect(dollarsBalanced("costs \\$5 and $x$")).toBe(true);
    expect(dollarsBalanced("$$a$$ $b")).toBe(false);
  });
});
