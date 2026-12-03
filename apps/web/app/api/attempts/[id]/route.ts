import { NextResponse } from "next/server";
import { uuidSchema } from "@/lib/api";
import { runAttempt } from "@/lib/attempt";
import { handleApiError, requireApiUser } from "@/lib/auth";

export async function GET(_req: Request, { params }: RouteContext<"/api/attempts/[id]">) {
  try {
    const user = await requireApiUser();
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return NextResponse.json({ error: "Attempt not found" }, { status: 404 });
    const res = await runAttempt(id, user.id, { type: "read" });
    return NextResponse.json(res.body, { status: res.status });
  } catch (err) {
    return handleApiError(err);
  }
}
