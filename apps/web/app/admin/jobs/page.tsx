import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { sql } from "@/lib/db";
import { retryJob } from "./actions";

export const metadata = { title: "Jobs · Admin" };

type Row = { id: number; type: string; payload: unknown; tries: number; last_error: string | null; updated_at: Date };

export default async function JobsPage() {
  const counts = await sql<{ status: string; n: number }[]>`select status, count(*)::int as n from jobs group by 1 order by 1`;
  const rows = await sql<Row[]>`
    select id, type, payload, tries, last_error, updated_at from jobs where status = 'failed'
    order by updated_at desc limit 100`;
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Failed jobs</h1>
        <p className="text-sm text-muted-foreground">
          {counts.map((c) => `${c.n} ${c.status}`).join(" · ") || "No jobs yet."}
        </p>
      </div>
      {rows.length === 0 && <p className="text-muted-foreground">No failed jobs.</p>}
      {rows.map((j) => (
        <Card key={j.id} data-testid="job-card">
          <CardContent className="flex flex-col gap-2 p-4 text-sm">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-semibold">
                #{j.id} {j.type}
              </span>
              <span className="text-muted-foreground">
                {j.tries} tries · last {j.updated_at.toISOString().replace("T", " ").slice(0, 19)} UTC
              </span>
              <form action={retryJob} className="ml-auto">
                <input type="hidden" name="id" value={j.id} />
                <Button type="submit" size="sm" variant="outline">
                  Retry
                </Button>
              </form>
            </div>
            <code className="break-all text-xs text-muted-foreground">{JSON.stringify(j.payload)}</code>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-muted/50 p-2 text-xs">{j.last_error}</pre>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
