import { attemptMutation } from "@/lib/api";

export function POST(req: Request, { params }: RouteContext<"/api/attempts/[id]/heartbeat">) {
  return attemptMutation(req, params, "heartbeat", (b) => ({ type: "heartbeat", position: b.position }));
}
