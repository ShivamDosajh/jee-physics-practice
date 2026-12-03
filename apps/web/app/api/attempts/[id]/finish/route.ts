import { attemptMutation } from "@/lib/api";

export function POST(req: Request, { params }: RouteContext<"/api/attempts/[id]/finish">) {
  return attemptMutation(req, params, "finish", (b) => ({ type: "finish", reason: b.reason }));
}
