import { attemptMutation } from "@/lib/api";

export function POST(req: Request, { params }: RouteContext<"/api/attempts/[id]/skip">) {
  return attemptMutation(req, params, "skip", (b) => ({ type: "skip", position: b.position }));
}
