"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MathInline, MathText } from "@/components/math-text";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";
import type { AttemptView } from "@/lib/attempt-view";
import { clientConfig } from "@/lib/config";
import { cn, formatMs } from "@/lib/utils";

type Mutation =
  | { path: "heartbeat" | "skip" | "next" | "reopen"; method?: "POST"; body: { position: number } }
  | { path: "answer"; method?: "POST"; body: { position: number; selected_option?: string; numeric_answer?: string } }
  | { path: "reasoning"; method: "PUT"; body: { position: number; text: string } }
  | { path: "finish"; method?: "POST"; body: { reason: "submit" | "quit" } };

/** Milliseconds since page load, immune to wall-clock changes. */
const mono = () => performance.now();

export function TestRunner({ initial }: { initial: AttemptView }) {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const [receivedAt, setReceivedAt] = useState(mono);
  const [tick, setTick] = useState(mono);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quitOpen, setQuitOpen] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  const id = view.attempt_id;

  const apply = useCallback((v: AttemptView) => {
    setView(v);
    setReceivedAt(mono());
  }, []);

  /** Sends one mutation; the response is always the full current state (200 or 409). */
  const send = useCallback(
    async (m: Mutation): Promise<boolean> => {
      try {
        const res = await fetch(`/api/attempts/${id}/${m.path}`, {
          method: m.method ?? "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(m.body),
        });
        if (res.status === 401) {
          router.push("/login");
          return false;
        }
        const data = await res.json().catch(() => null);
        if (res.ok) {
          apply(data as AttemptView);
          setError(null);
          return true;
        }
        if (res.status === 409 && data?.state) {
          apply(data.state as AttemptView);
          return false;
        }
        setError(data?.error ?? "Something went wrong. Try again.");
        return false;
      } catch {
        setError("Connection problem. Check your internet and try again.");
        return false;
      }
    },
    [id, apply, router],
  );

  const heartbeat = useCallback(() => {
    const v = viewRef.current;
    if (v.status !== "in_progress") return;
    void send({ path: "heartbeat", body: { position: v.current_position } });
  }, [send]);

  // Heartbeat every 10 s while the tab is visible, plus once whenever it becomes visible again.
  useEffect(() => {
    const iv = setInterval(() => {
      if (document.visibilityState === "visible") heartbeat();
    }, clientConfig.heartbeat_interval_ms);
    const onVis = () => {
      if (document.visibilityState === "visible") heartbeat();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(iv);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [heartbeat]);

  // Local countdown display, resynced from every server response.
  useEffect(() => {
    const iv = setInterval(() => setTick(mono()), 250);
    return () => clearInterval(iv);
  }, []);
  const sinceSync = Math.max(0, tick - receivedAt);
  const paused = view.phase === "reasoning";
  const timeLeft = paused ? view.time_left_ms : Math.max(0, view.time_left_ms - sinceSync);
  const reasoningLeft =
    view.reasoning_time_left_ms === null ? null : Math.max(0, view.reasoning_time_left_ms - sinceSync);

  // When the local clock runs out, ask the server (which decides) every second.
  const lastZeroPing = useRef(0);
  useEffect(() => {
    if (view.status === "in_progress" && !paused && timeLeft <= 0 && tick - lastZeroPing.current > 1000) {
      lastZeroPing.current = tick;
      heartbeat();
    }
  }, [timeLeft, paused, view.status, tick, heartbeat]);

  // Finished: time-up modal, otherwise straight to the report.
  useEffect(() => {
    if (view.status === "in_progress") return;
    const delay = view.status === "timed_out" ? 2500 : 0;
    const t = setTimeout(() => router.replace(`/report/${id}`), delay);
    return () => clearTimeout(t);
  }, [view.status, id, router]);

  const counts = useMemo(() => {
    const c = { answered: 0, skipped: 0, unseen: 0 };
    for (const i of view.items) if (i.state in c) c[i.state as keyof typeof c]++;
    return c;
  }, [view.items]);

  const total = view.items.length;

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="sticky top-0 z-10 border-b bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <span className="font-semibold" aria-live="polite">
            {view.phase === "review" ? "Review" : `Question ${view.current_position} of ${total}`}
          </span>
          <span
            className={cn("font-mono text-lg tabular-nums", timeLeft < 5 * 60_000 && "text-destructive")}
            aria-label="Time left"
            data-testid="time-left"
          >
            {formatMs(timeLeft)}
          </span>
          <Button variant="link" className="ml-auto h-auto p-0 text-muted-foreground" onClick={() => setQuitOpen(true)}>
            Quit
          </Button>
          <ol className="flex w-full flex-wrap gap-1" aria-label="Progress">
            {view.items.map((i) => {
              const current = view.phase !== "review" && i.position === view.current_position;
              return (
                <li
                  key={i.position}
                  title={`Question ${i.position}: ${current ? "current" : i.state}`}
                  aria-label={`Question ${i.position}: ${current ? "current" : i.state}`}
                  data-state={current ? "current" : i.state}
                  className={cn(
                    "h-2.5 w-2.5 rounded-full border",
                    i.state === "answered" && "border-primary bg-primary",
                    i.state === "skipped" && "border-warning bg-warning",
                    i.state === "unseen" && "border-input bg-card",
                    current && "ring-2 ring-ring ring-offset-1 ring-offset-card",
                  )}
                />
              );
            })}
          </ol>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 p-4">
        {error && (
          <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </p>
        )}
        {view.status === "in_progress" && view.phase === "question" && view.question && (
          <QuestionScreen
            key={`q-${view.current_position}`}
            view={view}
            busy={busy}
            onSubmit={async (answer) => {
              setBusy(true);
              await send({ path: "answer", body: { position: view.current_position, ...answer } });
              setBusy(false);
            }}
            onSkip={async () => {
              setBusy(true);
              await send({ path: "skip", body: { position: view.current_position } });
              setBusy(false);
            }}
          />
        )}
        {view.status === "in_progress" && view.phase === "reasoning" && (
          <ReasoningScreen
            key={`r-${view.current_position}`}
            view={view}
            reasoningLeft={reasoningLeft ?? 0}
            initialReasoningLeft={view.reasoning_time_left_ms ?? 0}
            send={send}
          />
        )}
        {view.status === "in_progress" && view.phase === "review" && (
          <ReviewScreen
            view={view}
            timeLeft={timeLeft}
            busy={busy}
            onOpen={async (position) => {
              setBusy(true);
              await send({ path: "reopen", body: { position } });
              setBusy(false);
            }}
            onSubmit={() => setSubmitOpen(true)}
          />
        )}
        {view.status !== "in_progress" && view.status !== "timed_out" && (
          <p role="status" className="text-muted-foreground">
            Test finished. Opening your report…
          </p>
        )}
      </main>

      <Dialog open={quitOpen} onClose={() => setQuitOpen(false)} title="Quit this test?">
        <p className="mb-4 text-sm text-muted-foreground">
          The test ends now and is graded as it stands. Unanswered questions score 0. You can&apos;t come back to it.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setQuitOpen(false)}>
            Keep going
          </Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await send({ path: "finish", body: { reason: "quit" } });
              setBusy(false);
              setQuitOpen(false);
            }}
          >
            Quit test
          </Button>
        </div>
      </Dialog>

      <Dialog open={submitOpen} onClose={() => setSubmitOpen(false)} title="Submit test?">
        <dl className="mb-4 grid grid-cols-2 gap-1 text-sm">
          <dt className="text-muted-foreground">Answered</dt>
          <dd className="tabular-nums" data-testid="confirm-answered">
            {counts.answered}
          </dd>
          <dt className="text-muted-foreground">Skipped</dt>
          <dd className="tabular-nums" data-testid="confirm-skipped">
            {counts.skipped}
          </dd>
          <dt className="text-muted-foreground">Time left</dt>
          <dd className="tabular-nums">{formatMs(timeLeft)}</dd>
        </dl>
        <p className="mb-4 text-sm text-muted-foreground">Skipped questions score 0. You can&apos;t change anything after submitting.</p>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setSubmitOpen(false)}>
            Go back
          </Button>
          <Button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await send({ path: "finish", body: { reason: "submit" } });
              setBusy(false);
              setSubmitOpen(false);
            }}
          >
            Submit test
          </Button>
        </div>
      </Dialog>

      <Dialog open={view.status === "timed_out"} title="Time's up" dismissible={false}>
        <p className="text-sm text-muted-foreground">Your answers have been submitted. Opening your report…</p>
      </Dialog>
    </div>
  );
}

function QuestionScreen({
  view,
  busy,
  onSubmit,
  onSkip,
}: {
  view: AttemptView;
  busy: boolean;
  onSubmit: (a: { selected_option: string } | { numeric_answer: string }) => void;
  onSkip: () => void;
}) {
  const q = view.question!;
  const [selected, setSelected] = useState<string | null>(null);
  const [numeric, setNumeric] = useState("");
  const numericValid = /^-?\d+(\.\d{1,4})?$/.test(numeric.trim());
  const canSubmit = q.type === "mcq" ? selected !== null : numericValid;

  // Keys 1-4 select options A-D (not while typing in a field).
  useEffect(() => {
    if (q.type !== "mcq") return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === "INPUT" && (el as HTMLInputElement).type !== "radio") return;
      if (el.tagName === "TEXTAREA" || e.metaKey || e.ctrlKey || e.altKey) return;
      const idx = ["1", "2", "3", "4"].indexOf(e.key);
      if (idx >= 0 && q.options?.[idx]) setSelected(q.options[idx].id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [q]);

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSubmit || busy) return;
        onSubmit(q.type === "mcq" ? { selected_option: selected! } : { numeric_answer: numeric.trim() });
      }}
    >
      <MathText text={q.stem} className="text-base" />
      {q.figure_url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={q.figure_url} alt={`Figure for question ${view.current_position}`} className="max-h-80 w-auto self-start rounded border" />
      )}
      {q.type === "mcq" ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">Options</legend>
          {q.options!.map((o, idx) => (
            <label
              key={o.id}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-md border bg-card p-3 hover:bg-accent",
                selected === o.id && "border-primary bg-accent",
              )}
            >
              <input
                type="radio"
                name="option"
                value={o.id}
                checked={selected === o.id}
                onChange={() => setSelected(o.id)}
                className="mt-1 accent-[var(--primary)]"
                aria-keyshortcuts={String(idx + 1)}
              />
              <span className="font-semibold">{o.id}.</span>
              <span className="min-w-0 flex-1">
                <MathInline text={o.text} />
              </span>
            </label>
          ))}
          <p className="text-xs text-muted-foreground">Tip: press 1–4 to choose A–D.</p>
        </fieldset>
      ) : (
        <div className="flex flex-col gap-2">
          <Label htmlFor="numeric-answer">Your answer</Label>
          <Input
            id="numeric-answer"
            inputMode="decimal"
            autoComplete="off"
            value={numeric}
            onChange={(e) => setNumeric(e.target.value)}
            placeholder="e.g. 12 or -3.25"
            className="max-w-48 font-mono"
            aria-describedby="numeric-help"
          />
          <p id="numeric-help" className={cn("text-xs", numeric && !numericValid ? "text-destructive" : "text-muted-foreground")}>
            A number with an optional minus sign and at most 4 decimal places.
          </p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={!canSubmit || busy}>
          Submit
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onSkip}>
          Skip
        </Button>
        <p className="text-xs text-muted-foreground">Answers can&apos;t be changed after Submit.</p>
      </div>
    </form>
  );
}

function ReasoningScreen({
  view,
  reasoningLeft,
  initialReasoningLeft,
  send,
}: {
  view: AttemptView;
  reasoningLeft: number;
  initialReasoningLeft: number;
  send: (m: Mutation) => Promise<boolean>;
}) {
  const position = view.current_position;
  const [text, setText] = useState(view.reasoning_text ?? "");
  const [saved, setSaved] = useState<"saved" | "saving" | "dirty">("saved");
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);
  const textRef = useRef(text);
  const savedTextRef = useRef(text);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const max = clientConfig.reasoning_max_chars;

  const save = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const t = textRef.current;
    if (t === savedTextRef.current) return;
    setSaved("saving");
    const ok = await send({ path: "reasoning", method: "PUT", body: { position, text: t } });
    if (ok) savedTextRef.current = t;
    setSaved(textRef.current === savedTextRef.current ? "saved" : "dirty");
  }, [send, position]);

  const leave = useCallback(async () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
    await save();
    await send({ path: "next", body: { position } });
  }, [save, send, position]);

  // Auto-advance when the 3-minute pause runs out (the server enforces it too).
  useEffect(() => {
    const t = setTimeout(() => void leave(), Math.max(0, initialReasoningLeft));
    return () => clearTimeout(t);
  }, [initialReasoningLeft, leave]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-lg font-semibold" role="status">
        Answer saved.
      </p>
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <Label htmlFor="reasoning">Explain your reasoning (optional)</Label>
          <span className="text-sm text-muted-foreground" aria-label="Pause time left">
            Clock paused · <span className="font-mono tabular-nums">{formatMs(reasoningLeft)}</span>
          </span>
        </div>
        <Textarea
          id="reasoning"
          autoFocus
          value={text}
          maxLength={max}
          placeholder="How did you solve it? Name the concept or formula and your key steps."
          onChange={(e) => {
            const v = e.target.value.slice(0, max);
            setText(v);
            textRef.current = v;
            setSaved("dirty");
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => void save(), 1000);
          }}
          aria-describedby="reasoning-count"
        />
        <div className="flex justify-between text-xs text-muted-foreground">
          <span id="reasoning-count">
            {text.length} / {max}
          </span>
          <span aria-live="polite">{saved === "saving" ? "Saving…" : saved === "saved" ? (text ? "Saved" : "") : ""}</span>
        </div>
      </div>
      <Button className="self-start" disabled={leaving} onClick={() => void leave()}>
        Next question
      </Button>
    </div>
  );
}

function ReviewScreen({
  view,
  timeLeft,
  busy,
  onOpen,
  onSubmit,
}: {
  view: AttemptView;
  timeLeft: number;
  busy: boolean;
  onOpen: (position: number) => void;
  onSubmit: () => void;
}) {
  const skipped = view.items.filter((i) => i.state === "skipped");
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">You&apos;ve seen all {view.items.length} questions.</h1>
      <p className="text-muted-foreground">
        Time left: <span className="font-mono tabular-nums">{formatMs(timeLeft)}</span>
      </p>
      {skipped.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h2 className="font-medium">Skipped questions</h2>
          <ul className="flex flex-col divide-y rounded-md border bg-card">
            {skipped.map((i) => (
              <li key={i.position} className="flex items-center justify-between px-3 py-2">
                <span>Question {i.position}</span>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => onOpen(i.position)} aria-label={`Open question ${i.position}`}>
                  Open
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p>You haven&apos;t skipped anything.</p>
      )}
      <Button className="self-start" onClick={onSubmit} disabled={busy}>
        Submit test
      </Button>
    </div>
  );
}
