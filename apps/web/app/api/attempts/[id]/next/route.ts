import { attemptMutation } from "@/lib/api";

export function POST(req: Request, { params }: RouteContext<"/api/attempts/[id]/next">) {
  return attemptMutation(req, params, "next", (b) => ({ type: "next", position: b.position }));
}
