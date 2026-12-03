import { z } from "zod";
import syllabus from "../../../content/syllabus.json";

export const UNIT_IDS = syllabus.units.map((u) => u.id);
const subtopicsByUnit = new Map(syllabus.units.map((u) => [u.id, new Set(u.subtopics)]));

const optionSchema = z.object({
  id: z.enum(["A", "B", "C", "D"]),
  text: z.string().min(1).max(1000),
});

/** Counts unescaped `$` signs; inline and display math must both be balanced. */
export function dollarsBalanced(s: string): boolean {
  let count = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\") {
      i++;
      continue;
    }
    if (s[i] === "$") count++;
  }
  return count % 2 === 0;
}

/** One item of a question import file (spec section 3). */
export const questionImportSchema = z
  .object({
    external_id: z.string().min(1).max(120).regex(/^[A-Za-z0-9._-]+$/, "external_id: letters, digits, . _ - only"),
    unit_id: z.enum(UNIT_IDS as [string, ...string[]]),
    subtopic: z.string().min(1),
    type: z.enum(["mcq", "numerical"]),
    stem: z.string().min(1).max(5000),
    options: z.array(optionSchema).nullable(),
    correct_option: z.enum(["A", "B", "C", "D"]).nullable(),
    numeric_answer: z.number().finite().nullable(),
    tolerance: z.number().min(0).default(0),
    solution: z.string().min(1),
    difficulty: z.enum(["easy", "medium", "hard"]),
    skill: z.enum(["conceptual", "numerical", "graphical", "experimental"]),
    source_kind: z.enum(["pyq", "ai_variant", "dev_seed"]),
    source_year: z.number().int().min(2000).max(2100).nullable().optional(),
    source_shift: z.string().max(60).nullable().optional(),
    figure_url: z.string().max(300).nullable().optional(),
  })
  .superRefine((q, ctx) => {
    const subs = subtopicsByUnit.get(q.unit_id);
    if (subs && !subs.has(q.subtopic)) {
      ctx.addIssue({ code: "custom", path: ["subtopic"], message: `"${q.subtopic}" is not a subtopic of ${q.unit_id}` });
    }
    if (q.type === "mcq") {
      const ids = q.options?.map((o) => o.id) ?? [];
      if (!q.options || q.options.length !== 4 || [...ids].sort().join("") !== "ABCD") {
        ctx.addIssue({ code: "custom", path: ["options"], message: "MCQs need exactly 4 options with ids A-D" });
      } else if (new Set(q.options.map((o) => o.text.trim())).size !== 4) {
        ctx.addIssue({ code: "custom", path: ["options"], message: "MCQ options must be distinct" });
      }
      if (!q.correct_option) {
        ctx.addIssue({ code: "custom", path: ["correct_option"], message: "MCQs need exactly one correct option" });
      }
      if (q.numeric_answer !== null) {
        ctx.addIssue({ code: "custom", path: ["numeric_answer"], message: "MCQs must have numeric_answer null" });
      }
    } else {
      if (q.options !== null) ctx.addIssue({ code: "custom", path: ["options"], message: "Numerical questions need options: null" });
      if (q.correct_option !== null) {
        ctx.addIssue({ code: "custom", path: ["correct_option"], message: "Numerical questions need correct_option: null" });
      }
      if (q.numeric_answer === null) {
        ctx.addIssue({ code: "custom", path: ["numeric_answer"], message: "Numerical questions need numeric_answer" });
      }
    }
    for (const [field, text] of [
      ["stem", q.stem],
      ["solution", q.solution],
      ...(q.options ?? []).map((o) => [`options.${o.id}`, o.text] as const),
    ] as const) {
      if (!dollarsBalanced(text)) ctx.addIssue({ code: "custom", path: [field], message: `Unpaired $ in ${field}` });
    }
  });

export type QuestionImport = z.output<typeof questionImportSchema>;

export const questionFileSchema = z.array(questionImportSchema).min(1);

/** Imported pyq and dev_seed questions go live; ai_variant imports start in review. */
export function importStatus(q: QuestionImport): "live" | "in_review" {
  return q.source_kind === "ai_variant" ? "in_review" : "live";
}

/** Validates a whole file and returns human-readable errors with item indexes. */
export function validateQuestionFile(
  data: unknown,
): { ok: true; questions: QuestionImport[] } | { ok: false; errors: string[] } {
  const parsed = questionFileSchema.safeParse(data);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.slice(0, 50).map((i) => `[${i.path.join(".")}] ${i.message}`),
    };
  }
  const seen = new Set<string>();
  const dupes = parsed.data.filter((q) => (seen.has(q.external_id) ? true : (seen.add(q.external_id), false)));
  if (dupes.length) return { ok: false, errors: dupes.map((q) => `Duplicate external_id ${q.external_id}`) };
  return { ok: true, questions: parsed.data };
}
