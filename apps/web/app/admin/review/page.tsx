import { MathInline, MathText } from "@/components/math-text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { sql } from "@/lib/db";
import { UNITS, unitName } from "@/lib/syllabus";
import { setReviewStatus } from "./actions";
import { EditForm } from "./edit-form";

export const metadata = { title: "Review · Admin" };

type Q = {
  id: string;
  unit_id: string;
  subtopic: string;
  type: "mcq" | "numerical";
  stem: string;
  options: { id: string; text: string }[] | null;
  correct_option: string | null;
  numeric_answer: number | null;
  tolerance: number;
  solution: string;
  difficulty: string;
  skill: string;
  source_kind: string;
  verification: {
    passed?: boolean;
    reasons?: string[];
    blind?: { answer: string | number; confidence: number }[];
    sympy?: { passed: boolean; computed?: number; error?: string } | null;
  } | null;
  seed_id: string | null;
  seed_stem: string | null;
  seed_options: { id: string; text: string }[] | null;
  seed_answer: string | null;
  flags: number;
};

function answerOf(type: string, correct: string | null, numeric: number | null) {
  return type === "mcq" ? `(${correct})` : String(numeric);
}

function QuestionBody({ stem, options }: { stem: string; options: { id: string; text: string }[] | null }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <MathText text={stem} />
      {options && (
        <ol className="flex flex-col gap-1">
          {options.map((o) => (
            <li key={o.id}>
              ({o.id}) <MathInline text={o.text} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export default async function ReviewPage() {
  const rows = await sql<Q[]>`
    select q.id, q.unit_id, q.subtopic, q.type, q.stem, q.options, q.correct_option, q.numeric_answer,
           q.tolerance, q.solution, q.difficulty, q.skill, q.source_kind, q.verification,
           s.id as seed_id, s.stem as seed_stem, s.options as seed_options,
           coalesce(s.correct_option, s.numeric_answer::text) as seed_answer,
           (select count(*)::int from question_flags f where f.question_id = q.id) as flags
    from questions q left join questions s on s.id = q.seed_question_id
    where q.status = 'in_review' order by q.created_at, q.id limit 50`;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Review queue</h1>
        <p className="text-sm text-muted-foreground">{rows.length} question(s) waiting. Approve makes a question live.</p>
      </div>
      {rows.length === 0 && <p className="text-muted-foreground">Nothing to review.</p>}
      {rows.map((q) => {
        const v = q.verification;
        return (
          <Card key={q.id} data-testid="review-card">
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base">
                  {unitName(q.unit_id)} · {q.subtopic}
                </CardTitle>
                <Badge variant="outline">{q.type}</Badge>
                <Badge variant="outline">{q.difficulty}</Badge>
                <Badge variant="outline">{q.skill}</Badge>
                <Badge variant="secondary">{q.source_kind}</Badge>
                {q.flags > 0 && <Badge variant="warning">{q.flags} flag(s)</Badge>}
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="grid gap-4 lg:grid-cols-2">
                <section className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">Question</h3>
                  <QuestionBody stem={q.stem} options={q.options} />
                  <p className="text-sm">
                    <strong>Answer:</strong> {answerOf(q.type, q.correct_option, q.numeric_answer)}
                    {q.type === "numerical" && q.tolerance > 0 && ` ± ${q.tolerance}`}
                  </p>
                  <details className="rounded-md border p-2 text-sm">
                    <summary className="cursor-pointer font-medium">Solution</summary>
                    <MathText text={q.solution} className="mt-2" />
                  </details>
                </section>
                <section className="flex flex-col gap-2 rounded-md bg-muted/50 p-3">
                  <h3 className="text-sm font-semibold">Seed question</h3>
                  {q.seed_stem ? (
                    <>
                      <QuestionBody stem={q.seed_stem} options={q.seed_options} />
                      <p className="text-sm">
                        <strong>Answer:</strong> {q.seed_answer}
                      </p>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">No seed (imported or flagged question).</p>
                  )}
                </section>
              </div>
              {v && (
                <section className="flex flex-col gap-1 text-sm">
                  <h3 className="font-semibold">Verification</h3>
                  <p>
                    {v.passed ? <Badge variant="success">Passed</Badge> : <Badge variant="destructive">Failed</Badge>}{" "}
                    Blind solve:{" "}
                    {(v.blind ?? []).map((b, i) => (
                      <span key={i}>
                        {i > 0 && ", "}
                        {String(b.answer)} ({Math.round(b.confidence * 100)}%)
                      </span>
                    ))}
                    {" · "}SymPy:{" "}
                    {v.sympy ? (v.sympy.passed ? `passed (${v.sympy.computed?.toPrecision(4)})` : `failed: ${v.sympy.error ?? "differs"}`) : "no check"}
                  </p>
                  {v.reasons && v.reasons.length > 0 && (
                    <ul className="list-disc pl-5 text-muted-foreground">
                      {v.reasons.map((r) => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
              <div className="flex flex-wrap gap-2">
                <form action={setReviewStatus}>
                  <input type="hidden" name="id" value={q.id} />
                  <input type="hidden" name="to" value="live" />
                  <Button type="submit">Approve</Button>
                </form>
                <form action={setReviewStatus}>
                  <input type="hidden" name="id" value={q.id} />
                  <input type="hidden" name="to" value="retired" />
                  <Button type="submit" variant="outline">
                    Reject
                  </Button>
                </form>
              </div>
              <details className="rounded-md border p-3">
                <summary className="cursor-pointer text-sm font-medium">Edit</summary>
                <div className="mt-3">
                  <EditForm
                    q={{
                      id: q.id,
                      type: q.type,
                      subtopic: q.subtopic,
                      subtopics: UNITS.find((u) => u.id === q.unit_id)?.subtopics ?? [q.subtopic],
                      stem: q.stem,
                      options: q.options,
                      correct_option: q.correct_option,
                      numeric_answer: q.numeric_answer,
                      tolerance: q.tolerance,
                      solution: q.solution,
                      difficulty: q.difficulty,
                      skill: q.skill,
                    }}
                  />
                </div>
              </details>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
