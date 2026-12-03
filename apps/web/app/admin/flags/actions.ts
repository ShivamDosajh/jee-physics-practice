"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireApiAdmin } from "@/lib/auth";
import { sql } from "@/lib/db";

/** Clears a question's flags (the question was fine); an in-review question goes back live. */
export async function dismissFlags(formData: FormData) {
  await requireApiAdmin();
  const id = z.uuid().parse(formData.get("id"));
  await sql.begin(async (tx) => {
    await tx`delete from question_flags where question_id = ${id}`;
    await tx`update questions set status = 'live', updated_at = now() where id = ${id} and status = 'in_review'`;
  });
  revalidatePath("/admin/flags");
}

export async function retireFlagged(formData: FormData) {
  await requireApiAdmin();
  const id = z.uuid().parse(formData.get("id"));
  await sql`update questions set status = 'retired', updated_at = now() where id = ${id}`;
  revalidatePath("/admin/flags");
}
