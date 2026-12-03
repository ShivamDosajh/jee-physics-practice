import { expect, type Page } from "@playwright/test";
import postgres from "postgres";

export const sql = postgres(process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres", {
  onnotice: () => {},
  max: 2,
});

/** Deletes everything the test student has done, so each spec starts from a fresh account. */
export async function resetUser(email: string, opts: { keepClass?: boolean } = {}) {
  const [p] = await sql<{ id: string }[]>`select id from profiles where email = ${email}`;
  if (!p) return;
  await sql.begin(async (tx) => {
    await tx`delete from reports where attempt_id in (select id from attempts where user_id = ${p.id})`;
    await tx`delete from attempts where user_id = ${p.id}`;
    await tx`delete from test_sets where user_id = ${p.id}`;
    await tx`delete from mastery where user_id = ${p.id}`;
    await tx`delete from mastery_history where user_id = ${p.id}`;
    await tx`delete from question_flags where user_id = ${p.id}`;
    await tx`delete from jobs where payload->>'user_id' = ${p.id}`;
    if (!opts.keepClass) await tx`update profiles set class_level = null where id = ${p.id}`;
  });
}

export async function loginAsTestStudent(page: Page, opts: { classLevel?: "11" | "12" | "dropper" } = { classLevel: "12" }) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Log in as test student" }).click();
  await page.waitForURL(/\/(onboarding|dashboard)/);
  if (page.url().includes("/onboarding") && opts.classLevel) {
    await page.getByLabel(opts.classLevel === "dropper" ? "Dropper" : `Class ${opts.classLevel}`).check();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
  }
}

export async function loginAsTestAdmin(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Log in as test admin" }).click();
  await page.waitForURL(/\/(onboarding|dashboard)/);
  if (page.url().includes("/onboarding")) {
    await page.getByLabel("Dropper").check();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
  }
}

/** Reads "Question N of 30" from the header, or null on the review screen. */
export async function currentQuestionNumber(page: Page): Promise<number | null> {
  const header = page.getByText(/^Question \d+ of 30$/);
  if (!(await header.isVisible())) return null;
  const m = /Question (\d+) of 30/.exec((await header.textContent()) ?? "");
  return m ? Number(m[1]) : null;
}

/** Answers the question on screen (option via keyboard, or a number), then handles the reasoning screen. */
export async function answerCurrent(page: Page, explanation: string | null, opts: { key?: "1" | "2" | "3" | "4"; numeric?: string } = {}) {
  const numericInput = page.getByLabel("Your answer");
  if (await numericInput.isVisible()) {
    await numericInput.fill(opts.numeric ?? "5");
  } else {
    await page.locator("body").press(opts.key ?? "1");
  }
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(page.getByText("Answer saved.")).toBeVisible();
  if (explanation) {
    await page.getByLabel("Explain your reasoning (optional)").fill(explanation);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: "Next question" }).click();
  await expect(page.getByText("Answer saved.")).toBeHidden();
}

export async function skipCurrent(page: Page) {
  await page.getByRole("button", { name: "Skip", exact: true }).click();
}

export async function startDiagnostic(page: Page) {
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Start diagnostic" }).click();
  await expect(page).toHaveURL(/\/test\//);
  await expect(page.getByText("Question 1 of 30")).toBeVisible();
}
