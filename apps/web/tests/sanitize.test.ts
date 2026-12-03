import { describe, expect, it } from "vitest";
import config from "../../../content/config.json";
import devSeed from "../../../content/questions/dev_seed.json";
import { buildView } from "@/lib/attempt-view";
import { sanitizeQuestion } from "@/lib/sanitize";

describe("sanitizeQuestion", () => {
  it("never includes correct_option, numeric_answer or solution", () => {
    for (const q of devSeed) {
      const full = { ...q, id: "x", verification: { blind: [] }, correct_option: q.correct_option };
      const s = sanitizeQuestion(full);
      expect(Object.keys(s).sort()).toEqual(["figure_url", "options", "stem", "type"]);
      const json = JSON.stringify(buildView("a", snapshot(), s, null, Date.now(), config));
      expect(json).not.toContain("correct_option");
      expect(json).not.toContain("numeric_answer");
      expect(json).not.toContain("solution");
      expect(json).not.toContain(q.solution.slice(0, 40));
      expect(json).not.toMatch(/is_correct|marks/);
    }
  });

  it("drops extra keys inside options", () => {
    const s = sanitizeQuestion({
      stem: "x",
      type: "mcq",
      options: [{ id: "A", text: "1", correct: true }],
      figure_url: null,
    });
    expect(s.options).toEqual([{ id: "A", text: "1" }]);
  });
});

function snapshot() {
  return {
    status: "in_progress" as const,
    phase: "question" as const,
    currentPosition: 1,
    reasoningStartedAt: null,
    elapsedMs: 0,
    lastHeartbeatAt: null,
    finishedAt: null,
    score: null,
    items: [
      {
        position: 1,
        state: "unseen" as const,
        revisited: false,
        timeSpentMs: 0,
        selectedOption: null,
        numericAnswer: null,
        isCorrect: true,
        marks: 4,
        answeredAt: null,
      },
    ],
  };
}

describe("buildView time left", () => {
  it("subtracts the not-yet-credited time since the last heartbeat (capped at 15 s), except while reasoning", () => {
    const base = { ...snapshot(), elapsedMs: 60_000, lastHeartbeatAt: 1_000_000 };
    expect(buildView("a", base, null, null, 1_004_000, config).time_left_ms).toBe(config.time_limit_ms - 64_000);
    expect(buildView("a", base, null, null, 1_100_000, config).time_left_ms).toBe(config.time_limit_ms - 75_000);
    const paused = { ...base, phase: "reasoning" as const };
    expect(buildView("a", paused, null, null, 1_004_000, config).time_left_ms).toBe(config.time_limit_ms - 60_000);
  });
});
