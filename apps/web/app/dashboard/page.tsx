import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { SiteHeader } from "@/components/site-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth";
import { getDashboard } from "@/lib/dashboard";
import { getLatestRadar } from "@/lib/report-data";
import { RadarPanel } from "@/components/radar-panel";
import { startDiagnostic, startNextSet } from "./actions";

const statusLabel: Record<string, string> = {
  submitted: "Submitted",
  timed_out: "Timed out",
  quit: "Quit",
  expired: "Expired",
};

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const profile = await requireUser();
  const { error } = await searchParams;
  const data = await getDashboard(profile.id);
  const radar = await getLatestRadar(profile.id);

  let primary: React.ReactNode;
  if (data.inProgress) {
    primary = (
      <>
        <CardDescription>Test {data.inProgress.seq} is in progress. Your clock stopped when you left.</CardDescription>
        <Link href={`/test/${data.inProgress.attemptId}`} className={buttonVariants({ size: "lg" })}>
          Continue test
        </Link>
      </>
    );
  } else if (!data.latestSet) {
    primary = (
      <>
        <CardDescription>
          30 questions across the whole syllabus, 72 minutes, +4 / −1. After each answer you can explain how you
          solved it.
        </CardDescription>
        <form action={startDiagnostic}>
          <Button type="submit" size="lg">
            Start diagnostic
          </Button>
        </form>
      </>
    );
  } else if (data.latestSet.status === "ready" && data.latestSet.attemptStatus === null) {
    primary = (
      <>
        <CardDescription>Set {data.latestSet.seq} is built around your weakest units.</CardDescription>
        <form action={startNextSet}>
          <input type="hidden" name="set_id" value={data.latestSet.id} />
          <Button type="submit" size="lg">
            Start next set
          </Button>
        </form>
      </>
    );
  } else if (data.latestSet.status === "failed") {
    primary = <CardDescription>Your next set isn&apos;t ready yet. We&apos;re adding questions to the bank.</CardDescription>;
  } else {
    primary = (
      <>
        <AutoRefresh intervalMs={5000} />
        <CardDescription role="status">Preparing your next set…</CardDescription>
      </>
    );
  }

  return (
    <>
      <SiteHeader profile={profile} />
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 p-4">
        <h1 className="text-2xl font-bold">Dashboard</h1>
        {typeof error === "string" && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Card>
          <CardHeader>
            <CardTitle>{data.latestSet ? "Your next step" : "Take the diagnostic"}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col items-start gap-4">{primary}</CardContent>
        </Card>

        {radar && <RadarPanel clusters={radar.clusters} title={`Mastery after test ${radar.seq}`} />}

        <Card>
          <CardHeader>
            <CardTitle>Past tests</CardTitle>
          </CardHeader>
          <CardContent>
            {data.past.length === 0 ? (
              <p className="text-sm text-muted-foreground">No finished tests yet.</p>
            ) : (
              <ul className="divide-y">
                {data.past.map((p) => (
                  <li key={p.attemptId} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
                    <span className="font-medium">
                      Test {p.seq} {p.kind === "diagnostic" && "(diagnostic)"}
                    </span>
                    <span className="text-muted-foreground">
                      {p.finishedAt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                    </span>
                    <span className="tabular-nums">{p.score} / 120</span>
                    <span className="text-muted-foreground">{statusLabel[p.status] ?? p.status}</span>
                    <Link href={`/report/${p.attemptId}`} className="ml-auto text-primary underline-offset-4 hover:underline">
                      Report
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </main>
    </>
  );
}
