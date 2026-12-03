import { expect, test } from "@playwright/test";
import { answerCurrent, loginAsTestStudent, resetUser, startDiagnostic } from "./helpers";

function toMs(mmss: string): number {
  const [m, s] = mmss.trim().split(":").map(Number);
  return (m * 60 + s) * 1000;
}

test("reload mid-test lands on the same question with the same time left (±2 s)", async ({ page }) => {
  await resetUser("student@test.local");
  await loginAsTestStudent(page);
  await startDiagnostic(page);
  await answerCurrent(page, null);
  await answerCurrent(page, null);
  await expect(page.getByText("Question 3 of 30")).toBeVisible();
  await page.waitForTimeout(3000);

  const before = toMs((await page.getByTestId("time-left").textContent())!);
  await page.reload();
  await expect(page.getByText("Question 3 of 30")).toBeVisible();
  const after = toMs((await page.getByTestId("time-left").textContent())!);
  expect(Math.abs(after - before)).toBeLessThanOrEqual(2000);

  // Continue from the dashboard too.
  await page.goto("/dashboard");
  await page.getByRole("link", { name: "Continue test" }).click();
  await expect(page.getByText("Question 3 of 30")).toBeVisible();
});
