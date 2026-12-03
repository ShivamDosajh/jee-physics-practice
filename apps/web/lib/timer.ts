/** Pure heartbeat accrual (spec section 4, "Timer"). All times in epoch ms. */

export type Phase = "question" | "reasoning" | "review";

export type TimerConfig = {
  time_limit_ms: number;
  heartbeat_max_credit_ms: number;
  attempt_expiry_ms: number;
  reasoning_pause_cap_ms: number;
};

export type TimerState = {
  phase: Phase;
  elapsedMs: number;
  lastHeartbeatAt: number | null;
};

export type Accrual = {
  /** New attempts.elapsed_ms. */
  elapsedMs: number;
  /** Credit to add to the current item's time_spent_ms (phase "question" only). */
  itemCreditMs: number;
  /** New attempts.last_heartbeat_at (always now: a heartbeat or a phase change). */
  lastHeartbeatAt: number;
  timedOut: boolean;
  /** The tab was closed for longer than attempt_expiry_ms: finish as "expired", no credit. */
  expired: boolean;
};

/**
 * Applies one heartbeat at `now`.
 * - question: credit = min(now - last, max_credit) to elapsed and to the current item.
 * - review: the same credit to elapsed only.
 * - reasoning: no credit.
 * - A gap longer than the expiry window means the attempt expired; nothing is credited.
 * - Elapsed is clamped to the time limit, and reaching it means time is up.
 */
export function accrue(state: TimerState, now: number, cfg: TimerConfig): Accrual {
  const last = state.lastHeartbeatAt ?? now;
  const gap = Math.max(0, now - last);
  if (state.lastHeartbeatAt !== null && gap > cfg.attempt_expiry_ms) {
    return { elapsedMs: state.elapsedMs, itemCreditMs: 0, lastHeartbeatAt: now, timedOut: false, expired: true };
  }
  let credit = state.phase === "reasoning" ? 0 : Math.min(gap, cfg.heartbeat_max_credit_ms);
  credit = Math.max(0, Math.min(credit, cfg.time_limit_ms - state.elapsedMs));
  const elapsedMs = state.elapsedMs + credit;
  return {
    elapsedMs,
    itemCreditMs: state.phase === "question" ? credit : 0,
    lastHeartbeatAt: now,
    timedOut: elapsedMs >= cfg.time_limit_ms,
    expired: false,
  };
}

/** Read-only expiry check (no accrual), used on every read. */
export function isExpired(lastHeartbeatAt: number | null, now: number, cfg: Pick<TimerConfig, "attempt_expiry_ms">) {
  return lastHeartbeatAt !== null && now - lastHeartbeatAt > cfg.attempt_expiry_ms;
}

export function timeLeftMs(elapsedMs: number, cfg: Pick<TimerConfig, "time_limit_ms">): number {
  return Math.max(0, cfg.time_limit_ms - elapsedMs);
}

export function reasoningTimeLeftMs(
  reasoningStartedAt: number | null,
  now: number,
  cfg: Pick<TimerConfig, "reasoning_pause_cap_ms">,
): number {
  if (reasoningStartedAt === null) return cfg.reasoning_pause_cap_ms;
  return Math.max(0, cfg.reasoning_pause_cap_ms - (now - reasoningStartedAt));
}
