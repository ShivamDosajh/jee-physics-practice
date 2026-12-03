import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth";
import { saveClassLevel } from "./actions";

const choices = [
  { value: "11", label: "Class 11" },
  { value: "12", label: "Class 12" },
  { value: "dropper", label: "Dropper" },
] as const;

export default async function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  const profile = await requireUser({ allowNoClass: true });
  if (profile.class_level) redirect("/dashboard");
  const { error } = await searchParams;
  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Which class are you in?</CardTitle>
          <CardDescription>We ask once. Every test covers the full JEE Main physics syllabus.</CardDescription>
        </CardHeader>
        <CardContent>
          <form action={saveClassLevel} className="flex flex-col gap-4">
            <fieldset className="flex flex-col gap-2">
              <legend className="sr-only">Class</legend>
              {choices.map((c) => (
                <label
                  key={c.value}
                  className="flex cursor-pointer items-center gap-3 rounded-md border p-3 has-[:checked]:border-primary has-[:checked]:bg-accent"
                >
                  <input type="radio" name="class_level" value={c.value} required className="accent-[var(--primary)]" />
                  {c.label}
                </label>
              ))}
            </fieldset>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                Pick one option.
              </p>
            )}
            <Button type="submit">Continue</Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
