"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireApiAdmin } from "@/lib/auth";
import { sql } from "@/lib/db";

const VERDICTS = ["right", "partial", "wrong", "insufficient"] as const;
const MISTAKES = [
  "none",
  "concept_gap",
  "wrong_formula",
  "calculation_slip",
  "sign_or_unit_error",
  "misread_question",
  "incomplete",
] as const;

/** Stores the admin's label for one analysed explanation (confirm = same as the model's). */
export async function labelExplanation(formData: FormData) {
  await requireApiAdmin();
  const id = z.uuid().parse(formData.get("id"));
  const verdict = z.enum(VERDICTS).parse(formData.get("verdict"));
  const mistake = z.enum(MISTAKES).parse(formData.get("mistake_type"));
  await sql`
    update reasoning_entries set admin_verdict = ${verdict}, admin_mistake_type = ${mistake}, reviewed_at = now()
    where attempt_item_id = ${id}`;
  revalidatePath("/admin/labels");
}
