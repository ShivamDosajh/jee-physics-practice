import Link from "next/link";
import { startNextSet } from "@/app/dashboard/actions";
import { AutoRefresh } from "@/components/auto-refresh";
import { RadarPanel } from "@/components/radar-panel";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MISTAKE_LABELS, type MistakeKey, type Report } from "@/lib/report";
import { formatMs } from "@/lib/utils";
import { QuestionReview } from "./question-review";

type NextSet = { id: string; status: string; started: boolean } | null;
type Unit = Report["units"][number];

const STATUS_TEXT: Record<Report["headline"]["status"], string> = {
  submitted: "Submitted",
  timed_out: "Time ran out",
  quit: "Ended early",
  expired: "Expired (left unfinished for 24 hours)",
};

function Stat({ label, value, sub, testId }: { label: string; value: string; sub?: string; testId?: string }) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-1 p-4">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</span>
        <span className="text-2xl font-bold tabular-nums" data-testid={testId}>
          {value}
        </span>
        {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
      </CardContent>
    </Card>
  );
}

function UnitLine({ unit }: { unit: Unit }) {
  return (
    <li className="flex flex-col gap-0.5 rounded-md border p-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{unit.name}</span>
        <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
          {unit.mastery === null ? "—" : Math.round(unit.mastery)}
          {unit.delta !== null && unit.delta !== 0 && (
            <span className={unit.delta > 0 ? "text-success" : "text-destructive"}>
              {" "}
              ({unit.delta > 0 ? "+" : ""}
              {Math.round(unit.delta)})
            </span>
          )}
        </span>
      </div>
      <span className="text-sm text-muted-foreground">{unit.reason}</span>
    </li>
  );
}

function Lens({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-1 text-sm">{children}</CardContent>
    </Card>
  );
}

function NextSetAction({ nextSet }: { nextSet: NextSet }) {
  if (nextSet?.status === "ready" && !nextSet.started) {
    return (
      <form action={startNextSet}>
        <input type="hidden" name="set_id" value={nextSet.id} />
        <Button type="submit" size="lg">
          Start your next 30
        </Button>
      </form>
    );
  }
  if (nextSet?.started) {
    return (
      <Link href="/dashboard" className={buttonVariants({ size: "lg", variant: "outline" })}>
        Go to dashboard
      </Link>
    );
  }
  if (nextSet?.status === "failed") {
    return <p className="text-sm text-muted-foreground">Your next set isn&apos;t ready yet. We&apos;re adding questions and will retry.</p>;
  }
  return (
    <>
      <AutoRefresh intervalMs={5000} />
      <Button size="lg" disabled>
        Preparing…
      </Button>
    </>
  );
}

export function ReportView({ report, nextSet }: { report: Report; nextSet: NextSet }) {
  const h = report.headline;
  const unitById = new Map(report.units.map((u) => [u.id, u]));
  const pick = (ids: string[]) => ids.map((id) => unitById.get(id)).filter((u): u is Unit => !!u);
  const mistakeEntries = (Object.keys(MISTAKE_LABELS) as MistakeKey[]).map((k) => [k, report.mistakes[k] ?? 0] as const);
  const maxMistake = Math.max(1, ...mistakeEntries.map(([, n]) => n));
  const { speed, method, temperament } = report.lenses;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">
            {report.kind === "diagnostic" ? "Diagnostic report" : `Test ${report.set_seq} report`}
          </h1>
          <p className="text-sm text-muted-foreground">{STATUS_TEXT[h.status]}</p>
        </div>
        <NextSetAction nextSet={nextSet} />
      </div>

      <section aria-label="Headline" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Score" value={`${h.score} / ${h.max_score}`} sub={`${h.correct} right · ${h.wrong} wrong`} testId="score" />
        <Stat label="Accuracy" value={`${Math.round(h.accuracy_pct)}%`} sub="of questions you answered" />
        <Stat
          label="Attempt rate"
          value={`${Math.round(h.attempt_rate_pct)}%`}
          sub={`${h.skipped} skipped${h.not_reached ? ` · ${h.not_reached} not reached` : ""}`}
        />
        <Stat label="Time used" value={formatMs(h.time_used_ms)} sub="of 72:00" />
      </section>

      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <RadarPanel clusters={report.clusters} title="Your physics map" />
        <Card>
          <CardHeader>
            <CardTitle>Strengths and gaps</CardTitle>
            <CardDescription>Unit mastery out of 100, with the change from this test.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div>
              <h3 className="mb-2 text-sm font-semibold">Strengths</h3>
              {report.strengths.length ? (
                <ul className="flex flex-col gap-2">{pick(report.strengths).map((u) => <UnitLine key={u.id} unit={u} />)}</ul>
              ) : (
                <p className="text-sm text-muted-foreground">Not enough evidence yet.</p>
              )}
            </div>
            <div>
              <h3 className="mb-2 text-sm font-semibold">Gaps to work on</h3>
              {report.gaps.length ? (
                <ul className="flex flex-col gap-2">{pick(report.gaps).map((u) => <UnitLine key={u.id} unit={u} />)}</ul>
              ) : (
                <p className="text-sm text-muted-foreground">No clear gaps from this test.</p>
              )}
            </div>
            {report.not_assessed.length > 0 && (
              <div>
                <h3 className="mb-1 text-sm font-semibold">Not assessed yet</h3>
                <p className="text-sm text-muted-foreground">
                  {pick(report.not_assessed)
                    .map((u) => u.name)
                    .join(", ")}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <section aria-label="Lenses" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Lens title="Accuracy">
          <span className="text-2xl font-bold tabular-nums">{Math.round(report.lenses.accuracy_pct)}%</span>
          <span className="text-muted-foreground">
            {h.correct} of {h.correct + h.wrong} answered questions right.
          </span>
        </Lens>
        <Lens title="Speed">
          <span className="text-2xl font-bold tabular-nums">{speed.median_ms === null ? "—" : formatMs(speed.median_ms)}</span>
          <span className="text-muted-foreground">
            Median per answered question, against a pace of {formatMs(speed.pace_ms)}. {speed.slow_count} slow (over 3:36).
          </span>
        </Lens>
        <Lens title="Method">
          {method.right_pct === null ? (
            <span className="text-muted-foreground">Explain your reasoning next time to unlock this.</span>
          ) : (
            <>
              <span className="text-2xl font-bold tabular-nums">{Math.round(method.right_pct)}%</span>
              <span className="text-muted-foreground">
                right method across {method.explained} explanation{method.explained === 1 ? "" : "s"}.
              </span>
            </>
          )}
        </Lens>
        <Lens title="Temperament">
          <span>
            Attempt rate <strong className="tabular-nums">{Math.round(temperament.attempt_rate_pct)}%</strong>
          </span>
          <span>
            Marks lost to wrong answers <strong className="tabular-nums">{temperament.marks_lost}</strong>
          </span>
          <span>
            Likely guesses <strong className="tabular-nums">{temperament.likely_guesses}</strong>
            <span className="text-muted-foreground"> (wrong in under 30 s)</span>
          </span>
        </Lens>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Mistake breakdown</CardTitle>
          <CardDescription>Wrong answers by the kind of mistake found in your explanation.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col gap-2" data-testid="mistakes">
            {mistakeEntries.map(([k, n]) => (
              <li key={k} className="grid grid-cols-[minmax(0,10rem)_1fr_2rem] items-center gap-3 text-sm">
                <span className="truncate">{MISTAKE_LABELS[k]}</span>
                <span className="h-3 rounded-sm bg-muted" aria-hidden>
                  <span
                    className="block h-3 rounded-sm bg-chart-1"
                    style={{ width: `${(100 * n) / maxMistake}%` }}
                  />
                </span>
                <span className="text-right tabular-nums">{n}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <QuestionReview questions={report.questions} units={report.units.map((u) => ({ id: u.id, name: u.name }))} />
    </div>
  );
}
