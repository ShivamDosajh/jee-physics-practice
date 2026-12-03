import rawConfig from "../../../content/config.json";

export type AppConfig = typeof rawConfig;

/**
 * Shared constants from content/config.json (also read by the worker).
 * TIME_LIMIT_MS may override the test length; the e2e time-out test uses this
 * to run a server with a 20-second limit.
 */
export function getConfig(): AppConfig {
  const override = process.env.TIME_LIMIT_MS ? Number(process.env.TIME_LIMIT_MS) : NaN;
  if (Number.isFinite(override) && override > 0) {
    return { ...rawConfig, time_limit_ms: override };
  }
  return rawConfig;
}

/** Constants that are safe to use in client components (no env overrides). */
export const clientConfig = {
  questions_per_test: rawConfig.questions_per_test,
  reasoning_pause_cap_ms: rawConfig.reasoning_pause_cap_ms,
  reasoning_max_chars: rawConfig.reasoning_max_chars,
  heartbeat_interval_ms: rawConfig.heartbeat_interval_ms,
  pace_ms_per_question: rawConfig.pace_ms_per_question,
  slow_threshold_ms: rawConfig.slow_threshold_ms,
} as const;
