import { describe, expect, it } from "vitest";
import config from "../../../content/config.json";
import { accrue, isExpired, reasoningTimeLeftMs, timeLeftMs } from "@/lib/timer";

const cfg = config;
const T0 = 1_700_000_000_000;

describe("accrue", () => {
  it("credits the gap in phase question to elapsed and the item", () => {
    const a = accrue({ phase: "question", elapsedMs: 1000, lastHeartbeatAt: T0 }, T0 + 10_000, cfg);
    expect(a).toEqual({ elapsedMs: 11_000, itemCreditMs: 10_000, lastHeartbeatAt: T0 + 10_000, timedOut: false, expired: false });
  });

  it("caps credit at 15 s, so a closed tab or a long offline gap counts at most 15 s", () => {
    const a = accrue({ phase: "question", elapsedMs: 0, lastHeartbeatAt: T0 }, T0 + 60 * 60_000, cfg);
    expect(a.elapsedMs).toBe(15_000);
    expect(a.itemCreditMs).toBe(15_000);
  });

  it("gives no credit while reasoning", () => {
    const a = accrue({ phase: "reasoning", elapsedMs: 5000, lastHeartbeatAt: T0 }, T0 + 10_000, cfg);
    expect(a.elapsedMs).toBe(5000);
    expect(a.itemCreditMs).toBe(0);
    expect(a.lastHeartbeatAt).toBe(T0 + 10_000);
  });

  it("credits elapsed only in review", () => {
    const a = accrue({ phase: "review", elapsedMs: 5000, lastHeartbeatAt: T0 }, T0 + 8000, cfg);
    expect(a.elapsedMs).toBe(13_000);
    expect(a.itemCreditMs).toBe(0);
  });

  it("never credits negative time (clock skew)", () => {
    const a = accrue({ phase: "question", elapsedMs: 5000, lastHeartbeatAt: T0 }, T0 - 5000, cfg);
    expect(a.elapsedMs).toBe(5000);
  });

  it("treats a missing last heartbeat as no gap", () => {
    expect(accrue({ phase: "question", elapsedMs: 0, lastHeartbeatAt: null }, T0, cfg).elapsedMs).toBe(0);
  });

  it("times out when elapsed reaches the limit, and clamps to it", () => {
    const a = accrue({ phase: "question", elapsedMs: cfg.time_limit_ms - 4000, lastHeartbeatAt: T0 }, T0 + 10_000, cfg);
    expect(a.timedOut).toBe(true);
    expect(a.elapsedMs).toBe(cfg.time_limit_ms);
    expect(a.itemCreditMs).toBe(4000);
  });

  it("times out in review too", () => {
    const a = accrue({ phase: "review", elapsedMs: cfg.time_limit_ms - 1, lastHeartbeatAt: T0 }, T0 + 1000, cfg);
    expect(a.timedOut).toBe(true);
  });

  it("does not time out while reasoning (the clock is paused)", () => {
    const a = accrue({ phase: "reasoning", elapsedMs: cfg.time_limit_ms - 1, lastHeartbeatAt: T0 }, T0 + 1000, cfg);
    expect(a.timedOut).toBe(false);
  });

  it("expires after more than 24 h without a heartbeat, with no credit", () => {
    const a = accrue({ phase: "question", elapsedMs: 1000, lastHeartbeatAt: T0 }, T0 + cfg.attempt_expiry_ms + 1, cfg);
    expect(a.expired).toBe(true);
    expect(a.elapsedMs).toBe(1000);
    const b = accrue({ phase: "question", elapsedMs: 1000, lastHeartbeatAt: T0 }, T0 + cfg.attempt_expiry_ms, cfg);
    expect(b.expired).toBe(false);
  });

  it("simulates a session: question, pause, tab closed, review", () => {
    let s = { phase: "question" as const, elapsedMs: 0, lastHeartbeatAt: T0 as number | null };
    let t = T0;
    for (let i = 0; i < 6; i++) {
      t += 10_000;
      s = { ...s, ...pick(accrue(s, t, cfg)) };
    }
    expect(s.elapsedMs).toBe(60_000);
    // Tab closed for 5 minutes, then a heartbeat.
    t += 5 * 60_000;
    s = { ...s, ...pick(accrue(s, t, cfg)) };
    expect(s.elapsedMs).toBe(75_000);
    // Reasoning for 2 minutes: nothing.
    const r = accrue({ ...s, phase: "reasoning" }, t + 120_000, cfg);
    expect(r.elapsedMs).toBe(75_000);
  });
});

function pick(a: ReturnType<typeof accrue>) {
  return { elapsedMs: a.elapsedMs, lastHeartbeatAt: a.lastHeartbeatAt };
}

describe("time left helpers", () => {
  it("computes time left and reasoning time left", () => {
    expect(timeLeftMs(1000, cfg)).toBe(cfg.time_limit_ms - 1000);
    expect(timeLeftMs(cfg.time_limit_ms + 5, cfg)).toBe(0);
    expect(reasoningTimeLeftMs(T0, T0 + 30_000, cfg)).toBe(150_000);
    expect(reasoningTimeLeftMs(T0, T0 + 999_000, cfg)).toBe(0);
  });
  it("isExpired checks the 24 h window", () => {
    expect(isExpired(T0, T0 + cfg.attempt_expiry_ms + 1, cfg)).toBe(true);
    expect(isExpired(null, T0, cfg)).toBe(false);
  });
});
