import { MathText } from "@/components/math-text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label, Select } from "@/components/ui/input";
import { sql } from "@/lib/db";
import { unitName } from "@/lib/syllabus";
import { labelExplanation } from "./actions";

export const metadata = { title: "Labels · Admin" };

const VERDICTS = ["right", "partial", "wrong", "insufficient"];
const MISTAKES = ["none", "concept_gap", "wrong_formula", "calculation_slip", "sign_or_unit_error", "misread_question", "incomplete"];

type Row = {
  id: string;
  unit_id: string;
  stem: string;
  type: string;
  student_answer: string | null;
  correct_answer: string | null;
  is_correct: boolean;
  text: string;
  verdict: string;
  mistake_type: string | null;
  confidence: number | null;
  note: string | null;
};

export default async function LabelsPage() {
  const [stats] = await sql<{ reviewed: number; verdict_agree: number; both_agree: number; pending: number }[]>`
    select count(*) filter (where reviewed_at is not null)::int as reviewed,
           count(*) filter (where reviewed_at is not null and admin_verdict = verdict)::int as verdict_agree,
           count(*) filter (where reviewed_at is not null and admin_verdict = verdict
                              and admin_mistake_type is not distinct from coalesce(mistake_type, 'none'))::int as both_agree,
           count(*) filter (where reviewed_at is null)::int as pending
    from reasoning_entries where analyzed_at is not null`;
  const rows = await sql<Row[]>`
    select r.attempt_item_id as id, q.unit_id, q.stem, q.type,
           coalesce(ai.selected_option, ai.numeric_answer::text) as student_answer,
           coalesce(q.correct_option, q.numeric_answer::text) as correct_answer,
           ai.is_correct, r.text, r.verdict, r.mistake_type, r.confidence, r.note
    from reasoning_entries r
    join attempt_items ai on ai.id = r.attempt_item_id
    join questions q on q.id = ai.question_id
    where r.analyzed_at is not null and r.reviewed_at is null
    order by random() limit 10`;
  const pct = (n: number) => (stats.reviewed ? `${Math.round((100 * n) / stats.reviewed)}%` : "—");

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Explanation labels</h1>
        <p className="text-sm text-muted-foreground">
          A random sample of analysed explanations. Confirm the model&apos;s label or correct it.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Reviewed", String(stats.reviewed)],
          ["Verdict agreement", pct(stats.verdict_agree)],
          ["Verdict + mistake agreement", pct(stats.both_agree)],
          ["Not yet reviewed", String(stats.pending)],
        ].map(([label, value]) => (
          <Card key={label}>
            <CardContent className="flex flex-col p-4">
              <span className="text-xs text-muted-foreground">{label}</span>
              <span className="text-2xl font-bold tabular-nums" data-testid={label === "Verdict agreement" ? "agreement" : undefined}>
                {value}
              </span>
            </CardContent>
          </Card>
        ))}
      </div>
      {rows.length === 0 && <p className="text-muted-foreground">No unreviewed explanations.</p>}
      {rows.map((r) => (
        <Card key={r.id} data-testid="label-card">
          <CardHeader>
            <CardTitle className="text-base">{unitName(r.unit_id)}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <MathText text={r.stem} />
            <p>
              Student answered <strong>{r.student_answer}</strong> (correct: {r.correct_answer}){" "}
              <Badge variant={r.is_correct ? "success" : "destructive"}>{r.is_correct ? "correct" : "wrong"}</Badge>
            </p>
            <blockquote className="whitespace-pre-wrap rounded-md bg-muted/50 p-3">{r.text}</blockquote>
            <p>
              Model: <Badge variant="outline">{r.verdict}</Badge> <Badge variant="outline">{r.mistake_type ?? "none"}</Badge>
              {r.confidence !== null && <span className="text-muted-foreground"> · confidence {r.confidence}</span>}
              {r.note && <span className="text-muted-foreground"> · “{r.note}”</span>}
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <form action={labelExplanation}>
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="verdict" value={r.verdict} />
                <input type="hidden" name="mistake_type" value={r.mistake_type ?? "none"} />
                <Button type="submit">Confirm</Button>
              </form>
              <form action={labelExplanation} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="id" value={r.id} />
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`v-${r.id}`}>Verdict</Label>
                  <Select id={`v-${r.id}`} name="verdict" defaultValue={r.verdict}>
                    {VERDICTS.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </Select>
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`m-${r.id}`}>Mistake type</Label>
                  <Select id={`m-${r.id}`} name="mistake_type" defaultValue={r.mistake_type ?? "none"}>
                    {MISTAKES.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </Select>
                </div>
                <Button type="submit" variant="outline">
                  Override
                </Button>
              </form>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
