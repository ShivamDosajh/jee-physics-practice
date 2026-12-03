import "server-only";
import { sql } from "./db";

export type DashboardData = {
  inProgress: { attemptId: string; seq: number } | null;
  latestSet: { id: string; seq: number; status: "assembling" | "ready" | "failed"; attemptStatus: string | null } | null;
  /** True after a finished attempt whose next set does not exist yet (worker still analysing). */
  awaitingNextSet: boolean;
  past: { attemptId: string; seq: number; kind: string; finishedAt: Date; score: number; status: string }[];
};

export async function getDashboard(userId: string): Promise<DashboardData> {
  const [inProgress] = await sql<{ attempt_id: string; seq: number }[]>`
    select a.id as attempt_id, s.seq from attempts a join test_sets s on s.id = a.set_id
    where a.user_id = ${userId} and a.status = 'in_progress'`;
  const [latest] = await sql<{ id: string; seq: number; status: "assembling" | "ready" | "failed"; attempt_status: string | null }[]>`
    select s.id, s.seq, s.status, a.status as attempt_status
    from test_sets s left join attempts a on a.set_id = s.id
    where s.user_id = ${userId} order by s.seq desc limit 1`;
  const past = await sql<{ attempt_id: string; seq: number; kind: string; finished_at: Date; score: number; status: string }[]>`
    select a.id as attempt_id, s.seq, s.kind, a.finished_at, a.score, a.status
    from attempts a join test_sets s on s.id = a.set_id
    where a.user_id = ${userId} and a.status <> 'in_progress'
    order by s.seq desc`;
  return {
    inProgress: inProgress ? { attemptId: inProgress.attempt_id, seq: inProgress.seq } : null,
    latestSet: latest
      ? { id: latest.id, seq: latest.seq, status: latest.status, attemptStatus: latest.attempt_status }
      : null,
    awaitingNextSet: !!latest && latest.attempt_status !== null && latest.attempt_status !== "in_progress",
    past: past.map((p) => ({
      attemptId: p.attempt_id,
      seq: p.seq,
      kind: p.kind,
      finishedAt: p.finished_at,
      score: p.score,
      status: p.status,
    })),
  };
}
