import Link from "next/link";
import { MathText } from "@/components/math-text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { sql } from "@/lib/db";
import { unitName } from "@/lib/syllabus";
import { dismissFlags, retireFlagged } from "./actions";

export const metadata = { title: "Flags · Admin" };

type Row = { id: string; unit_id: string; stem: string; status: string; flags: number; reasons: string[]; last: Date };

export default async function FlagsPage() {
  const rows = await sql<Row[]>`
    select q.id, q.unit_id, q.stem, q.status, count(f.id)::int as flags,
           array_agg(f.reason order by f.created_at desc) as reasons, max(f.created_at) as last
    from question_flags f join questions q on q.id = f.question_id
    group by q.id order by count(f.id) desc, max(f.created_at) desc limit 100`;
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Flagged questions</h1>
        <p className="text-sm text-muted-foreground">A second flag moves a live question to the review queue automatically.</p>
      </div>
      {rows.length === 0 && <p className="text-muted-foreground">No flags.</p>}
      {rows.map((r) => (
        <Card key={r.id} data-testid="flag-card">
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base">{unitName(r.unit_id)}</CardTitle>
              <Badge variant="warning">
                {r.flags} flag{r.flags === 1 ? "" : "s"}
              </Badge>
              <Badge variant="outline">{r.status}</Badge>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <MathText text={r.stem} />
            <ul className="list-disc pl-5 text-muted-foreground">
              {r.reasons.map((reason, i) => (
                <li key={i}>{reason}</li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              {r.status === "in_review" && (
                <Link href="/admin/review" className="text-primary underline-offset-4 hover:underline">
                  Open the review queue
                </Link>
              )}
              <form action={dismissFlags}>
                <input type="hidden" name="id" value={r.id} />
                <Button type="submit" variant="outline" size="sm">
                  Dismiss flags
                </Button>
              </form>
              {r.status !== "retired" && (
                <form action={retireFlagged}>
                  <input type="hidden" name="id" value={r.id} />
                  <Button type="submit" variant="destructive" size="sm">
                    Retire question
                  </Button>
                </form>
              )}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
