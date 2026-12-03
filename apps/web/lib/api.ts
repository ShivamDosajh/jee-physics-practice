import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { runAttempt, type AttemptRequest } from "./attempt";
import { handleApiError, requireApiUser } from "./auth";

export const positionSchema = z.number().int().min(1).max(30);
export const uuidSchema = z.uuid();

export const bodySchemas = {
  heartbeat: z.object({ position: positionSchema }).strict(),
  answer: z.union([
    z.object({ position: positionSchema, selected_option: z.enum(["A", "B", "C", "D"]) }).strict(),
    // Numerical answers are validated as text (sign, digits, up to 4 decimals) in lib/grading.ts.
    z.object({ position: positionSchema, numeric_answer: z.union([z.string().max(32), z.number()]) }).strict(),
  ]),
  skip: z.object({ position: positionSchema }).strict(),
  reasoning: z.object({ position: positionSchema, text: z.string().max(2000) }).strict(),
  next: z.object({ position: positionSchema }).strict(),
  reopen: z.object({ position: positionSchema }).strict(),
  finish: z.object({ reason: z.enum(["submit", "quit"]) }).strict(),
} as const;

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}

export function invalid(error: z.ZodError | string) {
  const message = typeof error === "string" ? error : (error.issues[0]?.message ?? "Invalid request");
  return NextResponse.json({ error: message }, { status: 422 });
}

/** Shared handler for every /api/attempts/:id/* mutation. */
export async function attemptMutation<K extends keyof typeof bodySchemas>(
  req: Request,
  params: Promise<{ id: string }>,
  kind: K,
  toRequest: (body: z.infer<(typeof bodySchemas)[K]>) => AttemptRequest,
) {
  try {
    const user = await requireApiUser();
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return NextResponse.json({ error: "Attempt not found" }, { status: 404 });
    const parsed = bodySchemas[kind].safeParse(await readJson(req));
    if (!parsed.success) return invalid(parsed.error);
    const res = await runAttempt(id, user.id, toRequest(parsed.data as z.infer<(typeof bodySchemas)[K]>));
    return NextResponse.json(res.body, { status: res.status });
  } catch (err) {
    return handleApiError(err);
  }
}
