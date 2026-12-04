"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireApiAdmin } from "@/lib/auth";
import { sql } from "@/lib/db";
import { kickWorker } from "@/lib/worker-kick";

/** Puts a failed job back in the queue with a fresh retry budget. */
export async function retryJob(formData: FormData) {
  await requireApiAdmin();
  const id = z.coerce.number().int().positive().parse(formData.get("id"));
  await sql.begin(async (tx) => {
    const [job] = await tx<{ type: string; payload: { attempt_id?: string } }[]>`
      update jobs set status = 'queued', tries = 0, run_after = now(), updated_at = now()
      where id = ${id} and status = 'failed' returning type, payload`;
    if (job?.type === "analyze_attempt" && job.payload.attempt_id) {
      await tx`update attempts set analysis_status = 'pending' where id = ${job.payload.attempt_id} and analysis_status = 'failed'`;
    }
  });
  kickWorker();
  revalidatePath("/admin/jobs");
}
