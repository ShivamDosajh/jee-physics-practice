"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { AttemptStartError, ensureDiagnosticSet, startSet } from "@/lib/attempt";
import { requireUser } from "@/lib/auth";

async function startAndGo(setId: string, userId: string): Promise<never> {
  let attemptId: string;
  try {
    attemptId = await startSet(setId, userId);
  } catch (err) {
    if (err instanceof AttemptStartError && err.attemptId && err.message === "Another test is in progress") {
      redirect(`/test/${err.attemptId}`);
    }
    if (err instanceof AttemptStartError) redirect(`/dashboard?error=${encodeURIComponent(err.message)}`);
    throw err;
  }
  redirect(`/test/${attemptId}`);
}

export async function startDiagnostic() {
  const profile = await requireUser();
  const setId = await ensureDiagnosticSet(profile.id);
  await startAndGo(setId, profile.id);
}

export async function startNextSet(formData: FormData) {
  const profile = await requireUser();
  const setId = z.uuid().parse(formData.get("set_id"));
  await startAndGo(setId, profile.id);
}
