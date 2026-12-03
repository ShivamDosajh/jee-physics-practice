import { expect, test } from "@playwright/test";
import { answerCurrent, loginAsTestStudent, resetUser, sql, startDiagnostic } from "./helpers";

test("second test: quit the diagnostic early, take the tailored set, see the comparison", async ({ page }) => {
  test.setTimeout(300_000);
  await resetUser("student@test.local");
  await loginAsTestStudent(page);

  // Diagnostic: answer 6 questions, then quit.
  await startDiagnostic(page);
  for (let n = 1; n <= 6; n++) {
    await answerCurrent(page, n % 2 ? "Used Newton's second law and solved for the unknown quantity." : null);
  }
  await page.getByRole("button", { name: "Quit", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Quit test" }).click();
  await expect(page).toHaveURL(/\/report\//);
  await expect(page.getByTestId("radar")).toBeVisible({ timeout: 10_000 });
  const diagAttempt = page.url().split("/report/")[1];

  // Set 2 from the dashboard.
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Start next set" }).click({ timeout: 20_000 });
  await expect(page.getByText("Question 1 of 30")).toBeVisible();
  const attempt2 = page.url().split("/test/")[1];
  const [set2] = await sql`
    select s.id, s.seq, s.allocation from test_sets s join attempts a on a.set_id = s.id where a.id = ${attempt2}`;
  expect(set2.seq).toBe(2);
  const slots: { question_id: string; type: string; unit_id: string; fallbacks: string[] }[] = set2.allocation.slots;
  expect(slots).toHaveLength(30);
  expect(slots.filter((s) => s.type === "numerical")).toHaveLength(6);
  const overlap = await sql`
    select i2.question_id from test_set_items i2
    join test_set_items i1 on i1.question_id = i2.question_id
    join attempts a on a.set_id = i1.set_id
    where i2.set_id = ${set2.id} and a.id = ${diagAttempt}`;
  for (const o of overlap) {
    expect(slots.find((s) => s.question_id === o.question_id)?.fallbacks).toContain("repeat_recent");
  }

  // Answer all 30 and submit.
  for (let n = 1; n <= 30; n++) {
    await expect(page.getByText(`Question ${n} of 30`)).toBeVisible();
    await answerCurrent(page, n % 3 === 0 ? "Energy conservation, then a calculation slip in the last step." : null, {
      key: (["1", "2", "3", "4"] as const)[n % 4],
    });
  }
  await page.getByRole("button", { name: "Submit test" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Submit test" }).click();
  await expect(page).toHaveURL(/\/report\//);
  await expect(page.getByRole("heading", { name: "Test 2 report" })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Before this test")).toBeVisible();
  await expect(page.getByTestId("review-item")).toHaveCount(30);

  // Set 3 is built from attempt 2.
  await expect(page.getByRole("button", { name: "Start your next 30" })).toBeVisible({ timeout: 20_000 });
  const [set3] = await sql`select seq, status from test_sets where source_attempt_id = ${attempt2}`;
  expect(set3).toEqual({ seq: 3, status: "ready" });
  await page.goto("/dashboard");
  await expect(page.getByRole("button", { name: "Start next set" })).toBeVisible();
  await expect(page.getByRole("link", { name: /report/i })).toHaveCount(2);
});
