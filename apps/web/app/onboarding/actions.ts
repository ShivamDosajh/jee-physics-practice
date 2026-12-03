"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { sql } from "@/lib/db";

const schema = z.object({ class_level: z.enum(["11", "12", "dropper"]) });

export async function saveClassLevel(formData: FormData) {
  const profile = await requireUser({ allowNoClass: true });
  const parsed = schema.safeParse({ class_level: formData.get("class_level") });
  if (!parsed.success) redirect("/onboarding?error=1");
  await sql`update profiles set class_level = ${parsed.data.class_level} where id = ${profile.id}`;
  redirect("/dashboard");
}
