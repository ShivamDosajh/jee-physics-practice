import { describe, expect, it } from "vitest";
import config from "../../../content/config.json";
import { nextUnseen, reduce, type Action, type Snapshot } from "@/lib/engine";

const cfg = config;
const T0 = 1_700_000_000_000;

function fresh(n = 30): Snapshot {
  return {
    status: "in_progress",
    phase: "question",
    currentPosition: 1,
    reasoningStartedAt: null,
    elapsedMs: 0,
    lastHeartbeatAt: T0,
    finishedAt: null,
    score: null,
    items: Array.from({ length: n }, (_, i) => ({
      position: i + 1,
      state: "unseen" as const,
      revisited: false,
      timeSpentMs: 0,
      selectedOption: null,
      numericAnswer: null,
      isCorrect: null,
      marks: null,
      answeredAt: null,
    })),
  };
}

const right = { is_correct: true, marks: 4 };
const wrong = { is_correct: false, marks: -1 };
const ans = (position: number, graded = right): Action => ({
  type: "answer",
  position,
  answer: { selected_option: "A" },
  graded,
});

/** Applies actions one second apart and asserts each succeeds. */
function run(s: Snapshot, actions: Action[], start = T0 + 1000): { s: Snapshot; t: number } {
  let t = start;
  for (const a of actions) {
    const r = reduce(s, a, t, cfg);
    if (!r.ok) throw new Error(`${a.type} failed: ${r.error}`);
    s = r.snapshot;
    t += 1000;
  }
  return { s, t };
}

describe("nextUnseen", () => {
  it("returns the lowest unseen position after p, or null", () => {
    const items = [
      { position: 1, state: "answered" as const },
      { position: 2, state: "unseen" as const },
      { position: 3, state: "skipped" as const },
      { position: 4, state: "unseen" as const },
    ];
    expect(nextUnseen(items, 1)).toBe(2);
    expect(nextUnseen(items, 2)).toBe(4);
    expect(nextUnseen(items, 4)).toBeNull();
  });
});

describe("forward pass", () => {
  it("submit → reasoning → next goes to the next unseen question", () => {
    let { s } = run(fresh(), [ans(1)]);
    expect(s.phase).toBe("reasoning");
    expect(s.items[0].state).toBe("answered");
    ({ s } = run(s, [{ type: "next", position: 1 }]));
    expect(s.phase).toBe("question");
    expect(s.currentPosition).toBe(2);
  });

  it("skip marks the item skipped and moves on without a reasoning screen", () => {
    const { s } = run(fresh(), [{ type: "skip", position: 1 }]);
    expect(s.items[0].state).toBe("skipped");
    expect(s.phase).toBe("question");
    expect(s.currentPosition).toBe(2);
  });

  it("goes to review after the last question", () => {
    const { s } = run(fresh(3), [ans(1), { type: "next", position: 1 }, { type: "skip", position: 2 }, ans(3), { type: "next", position: 3 }]);
    expect(s.phase).toBe("review");
  });

  it("stores the grade at submit time", () => {
    const { s } = run(fresh(), [ans(1, wrong)]);
    expect(s.items[0]).toMatchObject({ isCorrect: false, marks: -1, selectedOption: "A" });
  });
});

describe("review and revisits", () => {
  const toReview = (): Snapshot =>
    run(fresh(3), [{ type: "skip", position: 1 }, { type: "skip", position: 2 }, ans(3), { type: "next", position: 3 }]).s;

  it("reopens a skipped question and returns to review after answering it", () => {
    let s = toReview();
    expect(s.phase).toBe("review");
    ({ s } = run(s, [{ type: "reopen", position: 2 }]));
    expect(s).toMatchObject({ phase: "question", currentPosition: 2 });
    expect(s.items[1].revisited).toBe(true);
    ({ s } = run(s, [ans(2), { type: "next", position: 2 }]));
    expect(s.phase).toBe("review");
    expect(s.items[1].state).toBe("answered");
  });

  it("skipping a reopened question returns to review too", () => {
    let s = toReview();
    ({ s } = run(s, [{ type: "reopen", position: 1 }, { type: "skip", position: 1 }]));
    expect(s.phase).toBe("review");
    expect(s.items[0].state).toBe("skipped");
  });

  it("only skipped questions can be reopened, and only from review", () => {
    const s = toReview();
    expect(reduce(s, { type: "reopen", position: 3 }, T0 + 99_000, cfg).ok).toBe(false);
    const q = fresh();
    expect(reduce(q, { type: "reopen", position: 1 }, T0 + 1000, cfg).ok).toBe(false);
  });

  it("submit test is only allowed from review; quit works anywhere", () => {
    const q = fresh();
    const r1 = reduce(q, { type: "finish", reason: "submit" }, T0 + 1000, cfg);
    expect(r1.ok).toBe(false);
    const r2 = reduce(q, { type: "finish", reason: "quit" }, T0 + 1000, cfg);
    expect(r2.ok && r2.finished).toBe("quit");
  });
});

describe("conflicts and idempotency", () => {
  it("rejects a request for a position other than current_position with 409", () => {
    const r = reduce(fresh(), ans(5), T0 + 1000, cfg);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(409);
  });

  it("repeating submit, skip, next or reopen returns the current state", () => {
    let { s } = run(fresh(), [ans(1)]);
    const again = reduce(s, ans(1, wrong), T0 + 5000, cfg);
    expect(again.ok).toBe(true);
    expect(again.snapshot.items[0].marks).toBe(4); // answers are final
    ({ s } = run(s, [{ type: "next", position: 1 }]));
    expect(reduce(s, { type: "next", position: 1 }, T0 + 9000, cfg).ok).toBe(true);
    ({ s } = run(s, [{ type: "skip", position: 2 }], T0 + 10_000));
    const repeatSkip = reduce(s, { type: "skip", position: 2 }, T0 + 12_000, cfg);
    expect(repeatSkip.ok).toBe(true);
    expect(repeatSkip.snapshot.currentPosition).toBe(3);
  });

  it("does not allow answering an item that was already answered", () => {
    const { s } = run(fresh(3), [ans(1), { type: "next", position: 1 }]);
    const r = reduce(s, { type: "skip", position: 1 }, T0 + 9000, cfg);
    expect(r.ok).toBe(false);
  });

  it("finished attempts ignore every request", () => {
    const r = reduce(fresh(), { type: "finish", reason: "quit" }, T0 + 1000, cfg);
    const after = reduce(r.snapshot, ans(1), T0 + 2000, cfg);
    expect(after.ok).toBe(true);
    expect(after.snapshot.status).toBe("quit");
    expect(after.snapshot.items[0].state).toBe("not_reached");
  });
});

describe("reasoning phase", () => {
  it("allows saving reasoning only for the current item in reasoning", () => {
    const { s } = run(fresh(), [ans(1)]);
    const ok = reduce(s, { type: "reasoning", position: 1 }, T0 + 3000, cfg);
    expect(ok.ok && ok.saveReasoningFor).toBe(1);
    expect(reduce(fresh(), { type: "reasoning", position: 1 }, T0 + 3000, cfg).ok).toBe(false);
  });

  it("auto-advances once the 3-minute pause cap has passed, on the next request", () => {
    const { s } = run(fresh(), [ans(1)]);
    const start = s.reasoningStartedAt!;
    const before = reduce(s, { type: "heartbeat", position: 1 }, start + cfg.reasoning_pause_cap_ms - 1, cfg);
    expect(before.snapshot.phase).toBe("reasoning");
    const after = reduce(s, { type: "heartbeat", position: 1 }, start + cfg.reasoning_pause_cap_ms, cfg);
    expect(after.snapshot).toMatchObject({ phase: "question", currentPosition: 2 });
    // The clock was paused: no elapsed credit for the reasoning time.
    expect(after.snapshot.elapsedMs).toBe(s.elapsedMs);
  });

  it("still accepts the final autosave that triggers the auto-advance", () => {
    const { s } = run(fresh(), [ans(1)]);
    const r = reduce(s, { type: "reasoning", position: 1 }, s.reasoningStartedAt! + cfg.reasoning_pause_cap_ms + 500, cfg);
    expect(r.ok && r.saveReasoningFor).toBe(1);
    expect(r.snapshot.currentPosition).toBe(2);
  });
});

describe("timer integration", () => {
  it("heartbeats credit the current item; time-out finishes the attempt", () => {
    let s = fresh();
    let t = T0;
    for (let i = 0; i < 3; i++) {
      t += 10_000;
      const r = reduce(s, { type: "heartbeat", position: 1 }, t, cfg);
      s = r.snapshot;
    }
    expect(s.items[0].timeSpentMs).toBe(30_000);
    s = { ...s, elapsedMs: cfg.time_limit_ms - 5000 };
    const r = reduce(s, { type: "heartbeat", position: 1 }, t + 10_000, cfg);
    expect(r.ok && r.finished).toBe("timed_out");
    expect(r.snapshot.items.every((i) => i.state === "not_reached")).toBe(true);
  });

  it("a read after 24 h without heartbeats expires the attempt", () => {
    const r = reduce(fresh(), { type: "read" }, T0 + cfg.attempt_expiry_ms + 1, cfg);
    expect(r.ok && r.finished).toBe("expired");
  });

  it("finishing computes the score and marks unseen items not reached", () => {
    const { s } = run(fresh(3), [ans(1), { type: "next", position: 1 }, ans(2, wrong), { type: "next", position: 2 }]);
    const r = reduce(s, { type: "finish", reason: "quit" }, T0 + 99_000, cfg);
    expect(r.snapshot.score).toBe(3);
    expect(r.snapshot.items.map((i) => i.state)).toEqual(["answered", "answered", "not_reached"]);
  });
});
