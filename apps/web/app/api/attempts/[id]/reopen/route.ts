import { attemptMutation } from "@/lib/api";

export function POST(req: Request, { params }: RouteContext<"/api/attempts/[id]/reopen">) {
  return attemptMutation(req, params, "reopen", (b) => ({ type: "reopen", position: b.position }));
}
