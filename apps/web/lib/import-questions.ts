import type { Sql } from "./sql-client";
import { importStatus, validateQuestionFile, type QuestionImport } from "./question-schema";

export type ImportResult =
  | { ok: true; inserted: number; updated: number; unchanged: number }
  | { ok: false; errors: string[] };

const CONTENT_FIELDS = [
  "unit_id",
  "subtopic",
  "type",
  "stem",
  "options",
  "correct_option",
  "numeric_answer",
  "tolerance",
  "solution",
  "difficulty",
  "skill",
  "source_kind",
  "source_year",
  "source_shift",
  "figure_url",
] as const;

/**
 * Validates and upserts questions on external_id, all in one transaction.
 * New pyq/dev_seed questions go live; new ai_variant imports go to review.
 * Re-importing updates content but keeps the existing status (an admin's retire sticks).
 * Rows whose content is identical are left untouched, so repeat imports are no-ops.
 */
export async function importQuestions(sql: Sql, data: unknown): Promise<ImportResult> {
  const v = validateQuestionFile(data);
  if (!v.ok) return v;
  let inserted = 0;
  let updated = 0;
  let unchanged = 0;
  await sql.begin(async (tx) => {
    for (const q of v.questions) {
      const row = toRow(tx, q);
      const [res] = await tx<{ inserted: boolean }[]>`
        insert into questions ${tx(row)}
        on conflict (external_id) do update set
          ${tx(row, ...CONTENT_FIELDS)}, updated_at = now()
        where (${tx.unsafe(CONTENT_FIELDS.map((f) => `questions.${f}`).join(","))}) is distinct from
              (${tx.unsafe(CONTENT_FIELDS.map((f) => `excluded.${f}`).join(","))})
        returning (xmax = 0) as inserted`;
      if (!res) unchanged++;
      else if (res.inserted) inserted++;
      else updated++;
    }
  });
  return { ok: true, inserted, updated, unchanged };
}

function toRow(tx: { json: Sql["json"] }, q: QuestionImport) {
  return {
    external_id: q.external_id,
    unit_id: q.unit_id,
    subtopic: q.subtopic,
    type: q.type,
    stem: q.stem,
    options: q.options ? tx.json(q.options) : null,
    correct_option: q.correct_option,
    numeric_answer: q.numeric_answer,
    tolerance: q.tolerance,
    solution: q.solution,
    difficulty: q.difficulty,
    skill: q.skill,
    source_kind: q.source_kind,
    source_year: q.source_year ?? null,
    source_shift: q.source_shift ?? null,
    figure_url: q.figure_url ?? null,
    status: importStatus(q),
  };
}
