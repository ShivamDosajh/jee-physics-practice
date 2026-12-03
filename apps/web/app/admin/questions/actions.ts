"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireApiAdmin } from "@/lib/auth";
import { sql } from "@/lib/db";
import { importQuestions } from "@/lib/import-questions";

export type ImportState = { message?: string; errors?: string[] };

export async function importQuestionsAction(_prev: ImportState, formData: FormData): Promise<ImportState> {
  await requireApiAdmin();
  const file = formData.get("file");
  let text = String(formData.get("json") ?? "").trim();
  if (file instanceof File && file.size > 0) {
    if (file.size > 5_000_000) return { errors: ["File is larger than 5 MB"] };
    text = await file.text();
  }
  if (!text) return { errors: ["Paste JSON or choose a file"] };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { errors: [`Not valid JSON: ${(e as Error).message}`] };
  }
  const res = await importQuestions(sql, data);
  if (!res.ok) return { errors: res.errors };
  revalidatePath("/admin/questions");
  return { message: `${res.inserted} inserted, ${res.updated} updated, ${res.unchanged} unchanged` };
}

export async function retireQuestion(formData: FormData) {
  await requireApiAdmin();
  const id = z.uuid().parse(formData.get("id"));
  await sql`update questions set status = 'retired', updated_at = now() where id = ${id}`;
  revalidatePath("/admin/questions");
}
