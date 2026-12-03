"use client";

import { useState } from "react";
import { MathInline, MathText } from "@/components/math-text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label, Textarea } from "@/components/ui/input";
import { MISTAKE_LABELS, type MistakeKey, type Report } from "@/lib/report";
import { cn, formatMs } from "@/lib/utils";

type Q = Report["questions"][number];
type Filter = "all" | "wrong" | "skipped" | "slow";

const FILTERS: { id: Filter; label: string; test: (q: Q) => boolean }[] = [
  { id: "all", label: "All", test: () => true },
  { id: "wrong", label: "Wrong", test: (q) => q.state === "answered" && q.is_correct === false },
  { id: "skipped", label: "Skipped", test: (q) => q.state !== "answered" },
  { id: "slow", label: "Slow", test: (q) => q.slow },
];

const VERDICTS: Record<string, { label: string; variant: "success" | "warning" | "destructive" | "secondary" }> = {
  right: { label: "Right method", variant: "success" },
  partial: { label: "Partly right method", variant: "warning" },
  wrong: { label: "Wrong method", variant: "destructive" },
  insufficient: { label: "Couldn't judge method", variant: "secondary" },
};

function outcome(q: Q): { label: string; variant: "success" | "destructive" | "secondary" } {
  if (q.state === "skipped") return { label: "Skipped", variant: "secondary" };
  if (q.state === "not_reached") return { label: "Not reached", variant: "secondary" };
  return q.is_correct ? { label: `Correct +${q.marks}`, variant: "success" } : { label: `Wrong ${q.marks}`, variant: "destructive" };
}

function answerText(q: Q, value: string | null): React.ReactNode {
  if (value === null) return <span className="text-muted-foreground">—</span>;
  if (q.type === "numerical") return <span className="tabular-nums">{value}</span>;
  const opt = q.options?.find((o) => o.id === value);
  return (
    <span>
      ({value}) {opt && <MathInline text={opt.text} />}
    </span>
  );
}

function FlagButton({ questionId }: { questionId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [error, setError] = useState("");

  if (state === "done") return <p className="text-sm text-muted-foreground">Thanks — we&apos;ll review this question.</p>;
  if (!open) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        Flag this question
      </Button>
    );
  }
  const send = async () => {
    setState("sending");
    const res = await fetch(`/api/questions/${questionId}/flag`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason }),
    }).catch(() => null);
    if (res?.ok) {
      setState("done");
    } else {
      const body = (await res?.json().catch(() => null)) as { error?: string } | null;
      setError(body?.error ?? "Couldn't send the flag. Try again.");
      setState("error");
    }
  };
  const id = `flag-${questionId}`;
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>What&apos;s wrong with this question?</Label>
      <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} />
      {state === "error" && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button size="sm" onClick={send} disabled={reason.trim().length < 3 || state === "sending"}>
          Send flag
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function Item({ q, unitName }: { q: Q; unitName: string }) {
  const o = outcome(q);
  const verdict = q.verdict ? VERDICTS[q.verdict] : null;
  const mistake = q.mistake_type && q.mistake_type !== "none" ? MISTAKE_LABELS[q.mistake_type as MistakeKey] : null;
  return (
    <li data-testid="review-item">
      <details className="group rounded-md border">
        <summary className="flex cursor-pointer list-none items-center gap-3 p-3 hover:bg-accent/50 [&::-webkit-details-marker]:hidden">
          <span className="w-8 shrink-0 font-semibold tabular-nums">Q{q.position}</span>
          <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{unitName}</span>
          {q.slow && <Badge variant="warning">Slow</Badge>}
          <Badge variant={o.variant}>{o.label}</Badge>
          <span aria-hidden className="text-muted-foreground transition-transform group-open:rotate-90">
            ›
          </span>
        </summary>
        <div className="flex flex-col gap-4 border-t p-4">
          <MathText text={q.stem} />
          {q.options && (
            <ol className="flex flex-col gap-1 text-sm">
              {q.options.map((opt) => (
                <li
                  key={opt.id}
                  className={cn(
                    "rounded-md px-2 py-1",
                    opt.id === q.correct_answer && "bg-success/10",
                    opt.id === q.student_answer && opt.id !== q.correct_answer && "bg-destructive/10",
                  )}
                >
                  ({opt.id}) <MathInline text={opt.text} />
                </li>
              ))}
            </ol>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Your answer</dt>
            <dd>{answerText(q, q.student_answer)}</dd>
            <dt className="text-muted-foreground">Correct answer</dt>
            <dd>{answerText(q, q.correct_answer)}</dd>
            <dt className="text-muted-foreground">Time</dt>
            <dd className="tabular-nums">
              {formatMs(q.time_ms)} <span className="text-muted-foreground">(pace 2:24)</span>
            </dd>
          </dl>
          {(verdict || q.reasoning_text) && (
            <div className="flex flex-col gap-2 rounded-md bg-muted/50 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">Your explanation</span>
                {verdict && <Badge variant={verdict.variant}>{verdict.label}</Badge>}
                {mistake && <Badge variant="outline">{mistake}</Badge>}
              </div>
              {q.reasoning_text ? (
                <p className="whitespace-pre-wrap">{q.reasoning_text}</p>
              ) : (
                <p className="text-muted-foreground">No explanation given.</p>
              )}
              {q.note && <p className="text-muted-foreground">{q.note}</p>}
            </div>
          )}
          <details className="rounded-md border">
            <summary className="cursor-pointer p-2 text-sm font-medium">Full solution</summary>
            <div className="border-t p-3 text-sm">
              <MathText text={q.solution} />
            </div>
          </details>
          <FlagButton questionId={q.question_id} />
        </div>
      </details>
    </li>
  );
}

export function QuestionReview({ questions, units }: { questions: Q[]; units: { id: string; name: string }[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const names = new Map(units.map((u) => [u.id, u.name]));
  const active = FILTERS.find((f) => f.id === filter)!;
  const shown = questions.filter(active.test);
  return (
    <Card>
      <CardHeader className="gap-3">
        <CardTitle>Question review</CardTitle>
        <div role="group" aria-label="Filter questions" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Button
              key={f.id}
              size="sm"
              variant={filter === f.id ? "default" : "outline"}
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
            >
              {f.label} ({questions.filter(f.test).length})
            </Button>
          ))}
        </div>
      </CardHeader>
      <CardContent>
        {shown.length ? (
          <ul className="flex flex-col gap-2">
            {shown.map((q) => (
              <Item key={q.position} q={q} unitName={names.get(q.unit_id) ?? q.unit_id} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No questions match this filter.</p>
        )}
      </CardContent>
    </Card>
  );
}
