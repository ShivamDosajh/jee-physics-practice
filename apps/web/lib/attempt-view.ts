import type { AttemptStatus, ItemState, Snapshot } from "./engine";
import type { SanitizedQuestion } from "./sanitize";
import { reasoningTimeLeftMs, timeLeftMs, type Phase, type TimerConfig } from "./timer";

/** Everything the test page receives. Never contains correctness, marks or solutions. */
export type AttemptView = {
  attempt_id: string;
  status: AttemptStatus;
  phase: Phase;
  current_position: number;
  time_left_ms: number;
  reasoning_time_left_ms: number | null;
  items: { position: number; state: ItemState }[];
  /** The question at current_position while in phase "question" or "reasoning"; else null. */
  question: (SanitizedQuestion & { position: number }) | null;
  /** Saved reasoning draft for the current item (phase "reasoning" only). */
  reasoning_text: string | null;
};

export function buildView(
  attemptId: string,
  s: Snapshot,
  question: SanitizedQuestion | null,
  reasoningText: string | null,
  now: number,
  cfg: TimerConfig,
): AttemptView {
  const showQuestion = s.status === "in_progress" && s.phase !== "review" && question !== null;
  // Time since the last heartbeat that the next heartbeat will credit. Shown (not stored) so a
  // reload displays the same time left as the client's running countdown did.
  const pending =
    s.status === "in_progress" && s.phase !== "reasoning" && s.lastHeartbeatAt !== null
      ? Math.min(Math.max(0, now - s.lastHeartbeatAt), cfg.heartbeat_max_credit_ms)
      : 0;
  return {
    attempt_id: attemptId,
    status: s.status,
    phase: s.phase,
    current_position: s.currentPosition,
    time_left_ms: timeLeftMs(s.elapsedMs + pending, cfg),
    reasoning_time_left_ms:
      s.status === "in_progress" && s.phase === "reasoning" ? reasoningTimeLeftMs(s.reasoningStartedAt, now, cfg) : null,
    items: s.items.map((i) => ({ position: i.position, state: i.state })),
    question: showQuestion ? { position: s.currentPosition, ...question } : null,
    reasoning_text: s.status === "in_progress" && s.phase === "reasoning" ? (reasoningText ?? "") : null,
  };
}
