import { NextResponse } from "next/server";
import { uuidSchema } from "@/lib/api";
import { AttemptStartError, startSet } from "@/lib/attempt";
import { handleApiError, requireApiUser } from "@/lib/auth";

export async function POST(_req: Request, { params }: RouteContext<"/api/sets/[setId]/start">) {
  try {
    const user = await requireApiUser();
    const { setId } = await params;
    if (!uuidSchema.safeParse(setId).success) return NextResponse.json({ error: "Set not found" }, { status: 404 });
    const attemptId = await startSet(setId, user.id);
    return NextResponse.json({ attemptId });
  } catch (err) {
    if (err instanceof AttemptStartError) {
      return NextResponse.json({ error: err.message, attemptId: err.attemptId }, { status: err.status });
    }
    return handleApiError(err);
  }
}
