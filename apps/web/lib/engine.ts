/**
 * Pure test-engine reducer (spec section 4). lib/attempt.ts loads a snapshot under a row lock,
 * calls `reduce`, and persists the result. Nothing in here touches the database or the clock.
 */
import type { Answer } from "./grading";
import { accrue, isExpired, type Phase, type TimerConfig } from "./timer";

export type ItemState = "unseen" | "answered" | "skipped" | "not_reached";
export type AttemptStatus = "in_progress" | "submitted" | "timed_out" | "quit" | "expired";

export type ItemSnap = {
  position: number;
  state: ItemState;
  revisited: boolean;
  timeSpentMs: number;
  selectedOption: string | null;
  numericAnswer: number | null;
  isCorrect: boolean | null;
  marks: number | null;
  answeredAt: number | null;
};

export type Snapshot = {
  status: AttemptStatus;
  phase: Phase;
  currentPosition: number;
  reasoningStartedAt: number | null;
  elapsedMs: number;
  lastHeartbeatAt: number | null;
  finishedAt: number | null;
  score: number | null;
  items: ItemSnap[];
};

export type Action =
  | { type: "read" }
  | { type: "heartbeat"; position: number }
  | { type: "answer"; position: number; answer: Answer; graded: { is_correct: boolean; marks: number } }
  | { type: "skip"; position: number }
  | { type: "reasoning"; position: number }
  | { type: "next"; position: number }
  | { type: "reopen"; position: number }
  | { type: "finish"; reason: "submit" | "quit" };

export type ReduceResult =
  | {
      ok: true;
      snapshot: Snapshot;
      /** Set when this request finished the attempt (insert the analyze job). */
      finished: AttemptStatus | null;
      /** Set for a reasoning save the caller should persist. */
      saveReasoningFor: number | null;
    }
  | { ok: false; status: 409; error: string; snapshot: Snapshot; finished: AttemptStatus | null };

export type EngineConfig = TimerConfig;

function clone(s: Snapshot): Snapshot {
  return { ...s, items: s.items.map((i) => ({ ...i })) };
}

function item(s: Snapshot, position: number): ItemSnap | undefined {
  return s.items.find((i) => i.position === position);
}

/** Lowest unseen position greater than `from`, or null (forward-pass rule). */
export function nextUnseen(items: Pick<ItemSnap, "position" | "state">[], from: number): number | null {
  let best: number | null = null;
  for (const i of items) {
    if (i.state === "unseen" && i.position > from && (best === null || i.position < best)) best = i.position;
  }
  return best;
}

/** Leaves the item at `from`: a revisit returns to review, otherwise continue the forward pass. */
function advance(s: Snapshot, from: number, now: number): void {
  const it = item(s, from);
  s.reasoningStartedAt = null;
  s.lastHeartbeatAt = now;
  const next = it?.revisited ? null : nextUnseen(s.items, from);
  if (next === null) {
    s.phase = "review";
  } else {
    s.phase = "question";
    s.currentPosition = next;
  }
}

/** Finishes the attempt: unseen items become not_reached, score is the sum of marks. */
export function finish(s: Snapshot, status: Exclude<AttemptStatus, "in_progress">, now: number): void {
  for (const i of s.items) if (i.state === "unseen") i.state = "not_reached";
  s.status = status;
  s.finishedAt = now;
  s.reasoningStartedAt = null;
  s.score = s.items.reduce((sum, i) => sum + (i.marks ?? 0), 0);
}

export function reduce(prev: Snapshot, action: Action, now: number, cfg: EngineConfig): ReduceResult {
  const s = clone(prev);
  const done = (finished: AttemptStatus | null = null, saveReasoningFor: number | null = null): ReduceResult => ({
    ok: true,
    snapshot: s,
    finished,
    saveReasoningFor,
  });
  const conflict = (error: string): ReduceResult => ({ ok: false, status: 409, error, snapshot: s, finished: null });

  // Finished attempts are read-only; repeats of any request just return the current state.
  if (s.status !== "in_progress") return done();

  // 1. Timer: every mutation applies a heartbeat first. Reads only check expiry and time-out.
  if (action.type === "read") {
    if (isExpired(s.lastHeartbeatAt, now, cfg)) {
      finish(s, "expired", now);
      return done("expired");
    }
    if (s.elapsedMs >= cfg.time_limit_ms) {
      finish(s, "timed_out", now);
      return done("timed_out");
    }
  } else {
    const acc = accrue({ phase: s.phase, elapsedMs: s.elapsedMs, lastHeartbeatAt: s.lastHeartbeatAt }, now, cfg);
    s.lastHeartbeatAt = acc.lastHeartbeatAt;
    if (acc.expired) {
      finish(s, "expired", now);
      return done("expired");
    }
    s.elapsedMs = acc.elapsedMs;
    const cur = item(s, s.currentPosition);
    if (cur && acc.itemCreditMs > 0) cur.timeSpentMs += acc.itemCreditMs;
    if (acc.timedOut) {
      finish(s, "timed_out", now);
      return done("timed_out");
    }
  }

  // 2. Reasoning auto-advance once the pause cap has passed (enforced on the next request).
  let autoAdvancedFrom: number | null = null;
  if (
    s.phase === "reasoning" &&
    s.reasoningStartedAt !== null &&
    now - s.reasoningStartedAt >= cfg.reasoning_pause_cap_ms
  ) {
    autoAdvancedFrom = s.currentPosition;
    advance(s, s.currentPosition, now);
  }

  if (action.type === "read" || action.type === "heartbeat") return done();

  if (action.type === "finish") {
    if (action.reason === "submit" && s.phase !== "review") {
      return conflict("Submit the test from the review screen");
    }
    const status = action.reason === "submit" ? "submitted" : "quit";
    finish(s, status, now);
    return done(status);
  }

  const it = item(s, action.position);
  if (!it) return conflict("No such position");
  const atCurrent = s.currentPosition === action.position;

  switch (action.type) {
    case "answer": {
      if (s.phase === "question" && atCurrent && (it.state === "unseen" || it.state === "skipped")) {
        it.state = "answered";
        if ("selected_option" in action.answer) it.selectedOption = action.answer.selected_option;
        else it.numericAnswer = action.answer.numeric_answer;
        it.isCorrect = action.graded.is_correct;
        it.marks = action.graded.marks;
        it.answeredAt = now;
        s.phase = "reasoning";
        s.reasoningStartedAt = now;
        s.lastHeartbeatAt = now;
        return done();
      }
      if (it.state === "answered") return done(); // repeated submit: answers are final
      return conflict("This question is not open for an answer");
    }
    case "skip": {
      if (s.phase === "question" && atCurrent && (it.state === "unseen" || it.state === "skipped")) {
        it.state = "skipped";
        advance(s, action.position, now);
        return done();
      }
      if (it.state === "skipped") return done(); // repeated skip
      return conflict("This question cannot be skipped now");
    }
    case "reasoning": {
      if ((s.phase === "reasoning" && atCurrent) || autoAdvancedFrom === action.position) {
        return done(null, action.position);
      }
      return conflict("Reasoning can only be saved right after submitting this question");
    }
    case "next": {
      if (s.phase === "reasoning" && atCurrent) {
        advance(s, action.position, now);
        return done();
      }
      if (it.state === "answered") return done(); // repeated or auto-advanced already
      return conflict("Not on the reasoning screen for this question");
    }
    case "reopen": {
      if (s.phase === "review" && it.state === "skipped") {
        it.revisited = true;
        s.phase = "question";
        s.currentPosition = action.position;
        s.lastHeartbeatAt = now;
        return done();
      }
      if (s.phase === "question" && atCurrent && it.revisited) return done(); // repeated reopen
      return conflict("Only skipped questions can be reopened from the review screen");
    }
  }
}
