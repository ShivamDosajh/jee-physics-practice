import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { runAttempt } from "@/lib/attempt";
import { requireUser } from "@/lib/auth";
import { TestRunner } from "./test-runner";

export const metadata = { title: "Test · JEE Physics Practice" };

export default async function TestPage({ params }: PageProps<"/test/[attemptId]">) {
  const profile = await requireUser();
  const { attemptId } = await params;
  if (!z.uuid().safeParse(attemptId).success) notFound();
  // A read applies the expiry and time-out checks under the attempt lock.
  const res = await runAttempt(attemptId, profile.id, { type: "read" });
  if (res.status === 404) notFound();
  if (res.status !== 200) throw new Error("Could not load the attempt");
  if (res.body.status !== "in_progress") redirect(`/report/${attemptId}`);
  return <TestRunner initial={res.body} />;
}
