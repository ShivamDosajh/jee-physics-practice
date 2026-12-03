import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { AutoRefresh } from "@/components/auto-refresh";
import { SiteHeader } from "@/components/site-header";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth";
import { getReportState } from "@/lib/report-data";
import { ReportView } from "./report-view";

export const metadata = { title: "Report · JEE Physics Practice" };

export default async function ReportPage({ params }: PageProps<"/report/[attemptId]">) {
  const profile = await requireUser();
  const { attemptId } = await params;
  if (!z.uuid().safeParse(attemptId).success) notFound();
  const state = await getReportState(attemptId, profile.id);
  if (state.kind === "not_found") notFound();
  if (state.kind === "in_progress") redirect(`/test/${attemptId}`);

  return (
    <>
      <SiteHeader profile={profile} />
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 p-4">
        {state.kind === "processing" && (
          <Card>
            <AutoRefresh intervalMs={3000} />
            <CardHeader>
              <CardTitle>Analysing your test…</CardTitle>
            </CardHeader>
            <CardContent>
              <p role="status" className="text-muted-foreground">
                We&apos;re grading your answers and reading your explanations. This page updates by itself.
              </p>
            </CardContent>
          </Card>
        )}
        {state.kind === "failed" && (
          <Card>
            <CardHeader>
              <CardTitle>We couldn&apos;t build this report</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col items-start gap-3">
              <p className="text-muted-foreground">
                Your answers are saved and graded, but the analysis failed. We&apos;ve logged it and will retry.
              </p>
              <Link href="/dashboard" className={buttonVariants({ variant: "outline" })}>
                Back to dashboard
              </Link>
            </CardContent>
          </Card>
        )}
        {state.kind === "ready" && <ReportView report={state.report} nextSet={state.nextSet} />}
      </main>
    </>
  );
}
