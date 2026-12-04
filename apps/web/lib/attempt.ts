import "server-only";
import diagnostic from "../../../content/diagnostic.json";
import { buildView, type AttemptView } from "./attempt-view";
import { getConfig } from "./config";
import { sql, type TxSql } from "./db";
import { reduce, type Action, type AttemptStatus, type ItemSnap, type ItemState, type Snapshot } from "./engine";
import { grade, parseNumericInput, type Answer } from "./grading";
import { sanitizeQuestion } from "./sanitize";
import { kickWorker } from "./worker-kick";
import type { Phase } from "./timer";

/** A request against an attempt, as validated by the API layer. */
export type AttemptRequest =
  | { type: "read" }
  | { type: "heartbeat"; position: number }
  | { type: "answer"; position: number; selected_option?: "A" | "B" | "C" | "D"; numeric_answer?: unknown }
  | { type: "skip"; position: number }
  | { type: "reasoning"; position: number; text: string }
  | { type: "next"; position: number }
  | { type: "reopen"; position: number }
  | { type: "finish"; reason: "submit" | "quit" };

export type AttemptResponse =
  | { status: 200; body: AttemptView }
  | { status: 409; body: { error: string; state: AttemptView } }
  | { status: 404 | 422; body: { error: string } };

type AttemptRow = {
  id: string;
  user_id: string;
  status: AttemptStatus;
  phase: Phase;
  current_position: number;
  reasoning_started_at: Date | null;
  elapsed_ms: number;
  last_heartbeat_at: Date | null;
  finished_at: Date | null;
  score: number | null;
  now_ms: number;
};

type ItemRow = {
  position: number;
  state: ItemState;
  revisited: boolean;
  time_spent_ms: number;
  selected_option: string | null;
  numeric_answer: number | null;
  is_correct: boolean | null;
  marks: number | null;
  answered_at: Date | null;
};

const ms = (d: Date | null) => (d ? d.getTime() : null);
const date = (n: number | null) => (n === null ? null : new Date(n));

function toSnapshot(a: AttemptRow, items: ItemRow[]): Snapshot {
  return {
    status: a.status,
    phase: a.phase,
    currentPosition: a.current_position,
    reasoningStartedAt: ms(a.reasoning_started_at),
    elapsedMs: a.elapsed_ms,
    lastHeartbeatAt: ms(a.last_heartbeat_at),
    finishedAt: ms(a.finished_at),
    score: a.score,
    items: items.map(
      (i): ItemSnap => ({
        position: i.position,
        state: i.state,
        revisited: i.revisited,
        timeSpentMs: i.time_spent_ms,
        selectedOption: i.selected_option,
        numericAnswer: i.numeric_answer,
        isCorrect: i.is_correct,
        marks: i.marks,
        answeredAt: ms(i.answered_at),
      }),
    ),
  };
}

async function persist(tx: TxSql, attemptId: string, before: Snapshot, after: Snapshot) {
  await tx`
    update attempts set
      status = ${after.status}, phase = ${after.phase}, current_position = ${after.currentPosition},
      reasoning_started_at = ${date(after.reasoningStartedAt)}, elapsed_ms = ${after.elapsedMs},
      last_heartbeat_at = ${date(after.lastHeartbeatAt)}, finished_at = ${date(after.finishedAt)},
      score = ${after.score}
    where id = ${attemptId}`;
  for (const it of after.items) {
    const old = before.items.find((i) => i.position === it.position);
    if (old && JSON.stringify(old) === JSON.stringify(it)) continue;
    await tx`
      update attempt_items set
        state = ${it.state}, revisited = ${it.revisited}, time_spent_ms = ${it.timeSpentMs},
        selected_option = ${it.selectedOption}, numeric_answer = ${it.numericAnswer},
        is_correct = ${it.isCorrect}, marks = ${it.marks}, answered_at = ${date(it.answeredAt)}
      where attempt_id = ${attemptId} and position = ${it.position}`;
  }
}

async function questionAt(tx: TxSql, attemptId: string, position: number) {
  const [q] = await tx<
    {
      item_id: string;
      stem: string;
      type: "mcq" | "numerical";
      options: unknown;
      figure_url: string | null;
      correct_option: string | null;
      numeric_answer: number | null;
      tolerance: number;
    }[]
  >`
    select ai.id as item_id, q.stem, q.type, q.options, q.figure_url, q.correct_option, q.numeric_answer, q.tolerance
    from attempt_items ai join questions q on q.id = ai.question_id
    where ai.attempt_id = ${attemptId} and ai.position = ${position}`;
  return q ?? null;
}

async function viewFor(tx: TxSql, attemptId: string, s: Snapshot, now: number): Promise<AttemptView> {
  const cfg = getConfig();
  let question = null;
  let reasoningText: string | null = null;
  if (s.status === "in_progress" && s.phase !== "review") {
    const q = await questionAt(tx, attemptId, s.currentPosition);
    if (q) {
      question = sanitizeQuestion(q);
      if (s.phase === "reasoning") {
        const [r] = await tx<{ text: string }[]>`select text from reasoning_entries where attempt_item_id = ${q.item_id}`;
        reasoningText = r?.text ?? "";
      }
    }
  }
  return buildView(attemptId, s, question, reasoningText, now, cfg);
}

/**
 * Runs one request against an attempt in a single transaction: row lock, heartbeat,
 * reducer, persist, job enqueue. Every mutation is idempotent (see lib/engine.ts).
 */
export async function runAttempt(attemptId: string, userId: string, req: AttemptRequest): Promise<AttemptResponse> {
  const cfg = getConfig();
  let finished = false;
  const response = await sql.begin(async (tx): Promise<AttemptResponse> => {
    const [a] = await tx<AttemptRow[]>`
      select id, user_id, status, phase, current_position, reasoning_started_at, elapsed_ms,
             last_heartbeat_at, finished_at, score,
             (extract(epoch from clock_timestamp()) * 1000)::float8 as now_ms
      from attempts where id = ${attemptId} for update`;
    if (!a || a.user_id !== userId) return { status: 404, body: { error: "Attempt not found" } };
    const items = await tx<ItemRow[]>`
      select position, state, revisited, time_spent_ms, selected_option, numeric_answer, is_correct, marks, answered_at
      from attempt_items where attempt_id = ${attemptId} order by position`;
    const before = toSnapshot(a, items);
    const now = Math.round(a.now_ms);

    let action: Action;
    if (req.type === "answer") {
      const q = await questionAt(tx, attemptId, req.position);
      if (!q) return { status: 422, body: { error: "No such position" } };
      let answer: Answer;
      if (q.type === "mcq") {
        if (!req.selected_option) return { status: 422, body: { error: "Choose one of A, B, C or D" } };
        answer = { selected_option: req.selected_option };
      } else {
        const n = parseNumericInput(req.numeric_answer);
        if (n === null) {
          return {
            status: 422,
            body: { error: "Enter a number with an optional minus sign and at most 4 decimal places" },
          };
        }
        answer = { numeric_answer: n };
      }
      const graded =
        q.type === "mcq"
          ? grade({ type: "mcq", correct_option: q.correct_option! }, answer, cfg.marks)
          : grade({ type: "numerical", numeric_answer: q.numeric_answer!, tolerance: q.tolerance }, answer, cfg.marks);
      action = { type: "answer", position: req.position, answer, graded };
    } else if (req.type === "reasoning") {
      if (req.text.length > cfg.reasoning_max_chars) {
        return { status: 422, body: { error: `At most ${cfg.reasoning_max_chars} characters` } };
      }
      action = { type: "reasoning", position: req.position };
    } else {
      action = req;
    }

    const result = reduce(before, action, now, cfg);
    await persist(tx, attemptId, before, result.snapshot);

    if (result.ok && result.saveReasoningFor !== null && req.type === "reasoning") {
      await tx`
        insert into reasoning_entries (attempt_item_id, text, updated_at)
        select id, ${req.text}, now() from attempt_items
        where attempt_id = ${attemptId} and position = ${result.saveReasoningFor}
        on conflict (attempt_item_id) do update set text = excluded.text, updated_at = now()`;
    }
    if (result.finished) {
      finished = true;
      await tx`insert into jobs (type, payload) values ('analyze_attempt', ${tx.json({ attempt_id: attemptId })})`;
    }

    const view = await viewFor(tx, attemptId, result.snapshot, now);
    if (!result.ok) return { status: 409, body: { error: result.error, state: view } };
    return { status: 200, body: view };
  });
  if (finished) kickWorker(); // after commit, so the worker sees the analyze job
  return response;
}

export class AttemptStartError extends Error {
  constructor(
    public status: 404 | 409,
    message: string,
    public attemptId?: string,
  ) {
    super(message);
  }
}

/**
 * Creates the attempt and its 30 items from test_set_items. Idempotent for an attempt
 * already in progress on this set. 409 when the set was already taken or another test
 * is in progress.
 */
export async function startSet(setId: string, userId: string): Promise<string> {
  try {
    return await sql.begin(async (tx) => {
      const [set] = await tx<{ id: string; user_id: string; status: string }[]>`
        select id, user_id, status from test_sets where id = ${setId} for update`;
      if (!set || set.user_id !== userId) throw new AttemptStartError(404, "Set not found");
      if (set.status !== "ready") throw new AttemptStartError(409, "This set is not ready yet");
      const [existing] = await tx<{ id: string; status: string }[]>`select id, status from attempts where set_id = ${setId}`;
      if (existing) {
        if (existing.status === "in_progress") return existing.id;
        throw new AttemptStartError(409, "This set has already been taken", existing.id);
      }
      const [other] = await tx<{ id: string }[]>`
        select id from attempts where user_id = ${userId} and status = 'in_progress'`;
      if (other) throw new AttemptStartError(409, "Another test is in progress", other.id);
      const [attempt] = await tx<{ id: string }[]>`
        insert into attempts (set_id, user_id, last_heartbeat_at) values (${setId}, ${userId}, now()) returning id`;
      const inserted = await tx`
        insert into attempt_items (attempt_id, position, question_id)
        select ${attempt.id}, position, question_id from test_set_items where set_id = ${setId}`;
      if (inserted.count !== getConfig().questions_per_test) {
        throw new Error(`Set ${setId} has ${inserted.count} items`);
      }
      return attempt.id;
    });
  } catch (err) {
    // Two concurrent starts: the partial unique index on in-progress attempts rejects the loser.
    if ((err as { code?: string }).code === "23505") throw new AttemptStartError(409, "Another test is in progress");
    throw err;
  }
}

/** Creates the student's diagnostic (set seq 1) from content/diagnostic.json, or returns it. */
export async function ensureDiagnosticSet(userId: string): Promise<string> {
  return sql.begin(async (tx) => {
    const [existing] = await tx<{ id: string }[]>`select id from test_sets where user_id = ${userId} and seq = 1`;
    if (existing) return existing.id;
    const ids = diagnostic as string[];
    const qs = await tx<{ id: string; external_id: string }[]>`
      select id, external_id from questions where external_id in ${tx(ids)}`;
    const byExt = new Map(qs.map((q) => [q.external_id, q.id]));
    const missing = ids.filter((e) => !byExt.has(e));
    if (missing.length) throw new Error(`Diagnostic questions missing from the bank: ${missing.join(", ")}`);
    const [set] = await tx<{ id: string }[]>`
      insert into test_sets (user_id, kind, seq, status) values (${userId}, 'diagnostic', 1, 'ready')
      on conflict (user_id, seq) do nothing returning id`;
    if (!set) {
      const [again] = await tx<{ id: string }[]>`select id from test_sets where user_id = ${userId} and seq = 1`;
      return again.id;
    }
    await tx`
      insert into test_set_items ${tx(ids.map((e, i) => ({ set_id: set.id, position: i + 1, question_id: byExt.get(e)! })))}`;
    return set.id;
  });
}
