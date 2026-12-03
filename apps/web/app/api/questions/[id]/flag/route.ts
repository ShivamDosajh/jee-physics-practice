import { NextResponse } from "next/server";
import { z } from "zod";
import { invalid, readJson, uuidSchema } from "@/lib/api";
import { handleApiError, requireApiUser } from "@/lib/auth";
import { sql } from "@/lib/db";

const schema = z.object({ reason: z.string().trim().min(3).max(500) }).strict();

/**
 * A student flags a question they saw in a finished attempt. One flag per student per question;
 * the second distinct flag moves the question to in_review automatically.
 */
export async function POST(req: Request, { params }: RouteContext<"/api/questions/[id]/flag">) {
  try {
    const user = await requireApiUser();
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return NextResponse.json({ error: "Question not found" }, { status: 404 });
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return invalid(parsed.error);

    const result = await sql.begin(async (tx) => {
      const [seen] = await tx`
        select 1 from attempt_items ai join attempts a on a.id = ai.attempt_id
        where ai.question_id = ${id} and a.user_id = ${user.id} and a.status <> 'in_progress' limit 1`;
      if (!seen) return { status: 404 as const, body: { error: "You can flag a question after finishing a test that had it" } };
      await tx`
        insert into question_flags (question_id, user_id, reason) values (${id}, ${user.id}, ${parsed.data.reason})
        on conflict (question_id, user_id) do update set reason = excluded.reason`;
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from question_flags where question_id = ${id}`;
      if (n >= 2) {
        await tx`update questions set status = 'in_review', updated_at = now() where id = ${id} and status = 'live'`;
      }
      return { status: 200 as const, body: { flagged: true, flags: n } };
    });
    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    return handleApiError(err);
  }
}
