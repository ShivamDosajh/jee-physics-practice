/**
 * Strips everything but what the student needs to see from a question during a test.
 * Allow-list, not deny-list: correct_option, numeric_answer, tolerance, solution, verification,
 * source fields, ids and anything added to the table later never reach the browser.
 */
export type SanitizedQuestion = {
  stem: string;
  type: "mcq" | "numerical";
  options: { id: string; text: string }[] | null;
  figure_url: string | null;
};

export function sanitizeQuestion(q: {
  stem: string;
  type: string;
  options?: unknown;
  figure_url?: string | null;
}): SanitizedQuestion {
  const type = q.type === "numerical" ? "numerical" : "mcq";
  const options =
    type === "mcq" && Array.isArray(q.options)
      ? (q.options as { id: unknown; text: unknown }[]).map((o) => ({ id: String(o.id), text: String(o.text) }))
      : null;
  return { stem: String(q.stem), type, options, figure_url: q.figure_url ?? null };
}
