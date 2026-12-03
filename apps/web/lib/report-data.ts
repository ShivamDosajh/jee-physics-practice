import "server-only";
import { sql } from "./db";
import type { Report, ReportCluster } from "./report";

export type ReportState =
  | { kind: "not_found" }
  | { kind: "in_progress" }
  | { kind: "processing" }
  | { kind: "failed" }
  | { kind: "ready"; report: Report; nextSet: { id: string; status: string; started: boolean } | null };

export async function getReportState(attemptId: string, userId: string): Promise<ReportState> {
  const [a] = await sql<{ status: string; analysis_status: string; user_id: string; seq: number }[]>`
    select a.status, a.analysis_status, a.user_id, s.seq
    from attempts a join test_sets s on s.id = a.set_id where a.id = ${attemptId}`;
  if (!a || a.user_id !== userId) return { kind: "not_found" };
  if (a.status === "in_progress") return { kind: "in_progress" };
  const [r] = await sql<{ json: Report }[]>`select json from reports where attempt_id = ${attemptId}`;
  if (!r) return { kind: a.analysis_status === "failed" ? "failed" : "processing" };
  const [next] = await sql<{ id: string; status: string; started: boolean }[]>`
    select s.id, s.status, exists(select 1 from attempts x where x.set_id = s.id) as started
    from test_sets s where s.user_id = ${userId} and s.source_attempt_id = ${attemptId}
    order by s.seq desc limit 1`;
  return { kind: "ready", report: r.json, nextSet: next ?? null };
}

/** Cluster series from the user's latest report, for the dashboard radar. */
export async function getLatestRadar(userId: string): Promise<{ seq: number; clusters: ReportCluster[] } | null> {
  const [r] = await sql<{ json: Report }[]>`
    select r.json from reports r join attempts a on a.id = r.attempt_id
    where a.user_id = ${userId} order by r.created_at desc limit 1`;
  return r ? { seq: r.json.set_seq, clusters: r.json.clusters } : null;
}
