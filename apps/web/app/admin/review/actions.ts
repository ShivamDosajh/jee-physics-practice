"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireApiAdmin } from "@/lib/auth";
import { sql } from "@/lib/db";
import { questionImportSchema } from "@/lib/question-schema";

export async function setReviewStatus(formData: FormData) {
  await requireApiAdmin();
  const id = z.uuid().parse(formData.get("id"));
  const to = z.enum(["live", "retired"]).parse(formData.get("to"));
  await sql`update questions set status = ${to}, updated_at = now() where id = ${id} and status = 'in_review'`;
  revalidatePath("/admin/review");
}

export type EditState = { ok?: boolean; errors?: string[] };

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

/** Edits an in-review question; the fields are re-validated with the import schema. */
export async function editQuestion(_prev: EditState, fd: FormData): Promise<EditState> {
  await requireApiAdmin();
  const id = z.uuid().parse(fd.get("id"));
  const [q] = await sql<{ external_id: string | null; unit_id: string; type: string; source_kind: string }[]>`
    select external_id, unit_id, type, source_kind from questions where id = ${id}`;
  if (!q) return { errors: ["Question not found"] };
  const numeric = str(fd, "numeric_answer");
  const candidate = {
    external_id: q.external_id ?? "edited",
    unit_id: q.unit_id,
    subtopic: str(fd, "subtopic"),
    type: q.type,
    stem: str(fd, "stem"),
    options: q.type === "mcq" ? (["A", "B", "C", "D"] as const).map((o) => ({ id: o, text: str(fd, `option_${o}`) })) : null,
    correct_option: q.type === "mcq" ? str(fd, "correct_option") || null : null,
    numeric_answer: q.type === "numerical" ? (numeric === "" ? null : Number(numeric)) : null,
    tolerance: Number(str(fd, "tolerance") || "0"),
    solution: str(fd, "solution"),
    difficulty: str(fd, "difficulty"),
    skill: str(fd, "skill"),
    source_kind: q.source_kind,
  };
  const parsed = questionImportSchema.safeParse(candidate);
  if (!parsed.success) {
    return { errors: parsed.error.issues.map((i) => `[${i.path.join(".")}] ${i.message}`) };
  }
  const v = parsed.data;
  await sql`
    update questions set subtopic = ${v.subtopic}, stem = ${v.stem},
      options = ${v.options ? sql.json(v.options) : null}, correct_option = ${v.correct_option},
      numeric_answer = ${v.numeric_answer}, tolerance = ${v.tolerance}, solution = ${v.solution},
      difficulty = ${v.difficulty}, skill = ${v.skill}, updated_at = now()
    where id = ${id}`;
  revalidatePath("/admin/review");
  return { ok: true };
}
