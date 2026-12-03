import { attemptMutation } from "@/lib/api";

export function POST(req: Request, { params }: RouteContext<"/api/attempts/[id]/answer">) {
  return attemptMutation(req, params, "answer", (b) =>
    "selected_option" in b
      ? { type: "answer", position: b.position, selected_option: b.selected_option }
      : { type: "answer", position: b.position, numeric_answer: b.numeric_answer },
  );
}
