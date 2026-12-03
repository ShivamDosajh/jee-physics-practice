import Link from "next/link";
import { MathText } from "@/components/math-text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { sql } from "@/lib/db";
import { UNITS } from "@/lib/syllabus";
import { retireQuestion } from "./actions";
import { ImportForm } from "./import-form";

const STATUSES = ["draft", "in_review", "live", "retired"] as const;
const SOURCES = ["pyq", "ai_variant", "dev_seed"] as const;
const DIFFS = ["easy", "medium", "hard"] as const;
const TYPES = ["mcq", "numerical"] as const;

type Row = {
  id: string;
  external_id: string | null;
  unit_id: string;
  subtopic: string;
  type: string;
  difficulty: string;
  source_kind: string;
  status: string;
  stem: string;
};

function pick<T extends string>(v: string | string[] | undefined, allowed: readonly T[]): T | null {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : null;
}

export default async function AdminQuestionsPage({ searchParams }: PageProps<"/admin/questions">) {
  const sp = await searchParams;
  const unit = pick(sp.unit, UNITS.map((u) => u.id));
  const status = pick(sp.status, STATUSES);
  const source = pick(sp.source, SOURCES);

  const counts = await sql<{ unit_id: string; difficulty: string; type: string; n: number }[]>`
    select unit_id, difficulty, type, count(*)::int as n from questions where status = 'live'
    group by 1, 2, 3`;
  const count = (u: string, d: string, t: string) =>
    counts.find((c) => c.unit_id === u && c.difficulty === d && c.type === t)?.n ?? 0;

  const rows = await sql<Row[]>`
    select id, external_id, unit_id, subtopic, type, difficulty, source_kind, status, stem
    from questions
    where true
      ${unit ? sql`and unit_id = ${unit}` : sql``}
      ${status ? sql`and status = ${status}` : sql``}
      ${source ? sql`and source_kind = ${source}` : sql``}
    order by unit_id, difficulty, created_at
    limit 200`;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold">Questions</h1>

      <Card>
        <CardHeader>
          <CardTitle>Live questions per unit</CardTitle>
          <p className="text-sm text-muted-foreground">
            MCQ / numerical counts by difficulty. Zero cells (highlighted) are gaps in the bank.
          </p>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="py-1 pr-2 font-medium">Unit</th>
                {DIFFS.map((d) => (
                  <th key={d} className="px-2 py-1 font-medium capitalize">
                    {d} (MCQ / num)
                  </th>
                ))}
                <th className="px-2 py-1 font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {UNITS.map((u) => {
                const total = DIFFS.reduce((s, d) => s + TYPES.reduce((t, ty) => t + count(u.id, d, ty), 0), 0);
                return (
                  <tr key={u.id} className="border-t">
                    <td className="py-1 pr-2">
                      <span className="font-mono">{u.id}</span> {u.name}
                    </td>
                    {DIFFS.map((d) => (
                      <td key={d} className="px-2 py-1 tabular-nums">
                        {TYPES.map((t, i) => {
                          const n = count(u.id, d, t);
                          return (
                            <span key={t}>
                              {i > 0 && " / "}
                              <span className={n === 0 ? "rounded bg-warning/25 px-1" : undefined}>{n}</span>
                            </span>
                          );
                        })}
                      </td>
                    ))}
                    <td className="px-2 py-1 tabular-nums">{total}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Import questions</CardTitle>
          <p className="text-sm text-muted-foreground">
            Same validation as <code>pnpm import-questions</code>. Upserts on <code>external_id</code>.
          </p>
        </CardHeader>
        <CardContent>
          <ImportForm />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Browse</CardTitle>
          <form className="flex flex-wrap items-end gap-2" method="get">
            <label className="flex flex-col gap-1 text-sm">
              Unit
              <Select name="unit" defaultValue={unit ?? ""}>
                <option value="">All units</option>
                {UNITS.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.id} {u.name}
                  </option>
                ))}
              </Select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Status
              <Select name="status" defaultValue={status ?? ""}>
                <option value="">Any status</option>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Source
              <Select name="source" defaultValue={source ?? ""}>
                <option value="">Any source</option>
                {SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
            </label>
            <Button type="submit" variant="outline">
              Filter
            </Button>
            <Link href="/admin/questions" className="text-sm text-muted-foreground underline">
              Clear
            </Link>
          </form>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">{rows.length === 200 ? "First 200 matches" : `${rows.length} questions`}</p>
          {rows.map((q) => (
            <div key={q.id} className="flex flex-col gap-2 rounded-md border p-3" data-testid="question-row">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono">{q.external_id ?? q.id.slice(0, 8)}</span>
                <Badge variant="outline">{q.unit_id}</Badge>
                <Badge variant="secondary">{q.type}</Badge>
                <Badge variant="secondary">{q.difficulty}</Badge>
                <Badge variant="secondary">{q.source_kind}</Badge>
                <Badge variant={q.status === "live" ? "success" : q.status === "retired" ? "destructive" : "warning"}>
                  {q.status}
                </Badge>
                <span className="text-muted-foreground">{q.subtopic}</span>
                {q.status !== "retired" && (
                  <form action={retireQuestion} className="ml-auto">
                    <input type="hidden" name="id" value={q.id} />
                    <Button type="submit" size="sm" variant="ghost" className="text-destructive">
                      Retire
                    </Button>
                  </form>
                )}
              </div>
              <MathText text={q.stem} className="text-sm" />
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
