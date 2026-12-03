import { expect, test } from "@playwright/test";
import { loginAsTestStudent, resetUser, sql, startDiagnostic } from "./helpers";

// Runs against the second dev server, started with TIME_LIMIT_MS=20000.
test("with a 20 s limit the Time's up modal appears and the attempt ends timed_out", async ({ page }) => {
  await resetUser("student@test.local");
  await loginAsTestStudent(page);
  await startDiagnostic(page);
  await expect(page.getByRole("dialog", { name: "Time's up" })).toBeVisible({ timeout: 45_000 });
  await expect(page).toHaveURL(/\/report\//, { timeout: 15_000 });
  const attemptId = page.url().split("/report/")[1];
  const [a] = await sql`select status, elapsed_ms from attempts where id = ${attemptId}`;
  expect(a.status).toBe("timed_out");
  expect(Number(a.elapsed_ms)).toBe(20_000);
});
