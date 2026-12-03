import { attemptMutation } from "@/lib/api";

export function PUT(req: Request, { params }: RouteContext<"/api/attempts/[id]/reasoning">) {
  return attemptMutation(req, params, "reasoning", (b) => ({ type: "reasoning", position: b.position, text: b.text }));
}
