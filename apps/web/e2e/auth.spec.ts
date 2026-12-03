import { expect, test } from "@playwright/test";
import { loginAsTestAdmin, resetUser } from "./helpers";

test("test student signs in, picks a class once, lands on the dashboard", async ({ page }) => {
  await resetUser("student@test.local");
  await page.goto("/");
  await page.getByRole("link", { name: "Take the free diagnostic" }).click();
  await page.getByRole("button", { name: "Log in as test student" }).click();
  await expect(page).toHaveURL(/\/onboarding/);
  await page.getByLabel("Class 12").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  // Onboarding is required only once.
  await page.goto("/onboarding");
  await expect(page).toHaveURL(/\/dashboard/);
  // Students cannot see admin pages.
  const res = await page.goto("/admin/questions");
  expect(res?.status()).toBe(404);
});

test("email sign-up creates an account without any confirmation step", async ({ page }) => {
  const email = `e2e-${Date.now()}@example.com`;
  await page.goto("/login");
  await page.getByRole("button", { name: "New here? Create account" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("a-long-password-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding/);
});

test("test admin gets the admin role", async ({ page }) => {
  await loginAsTestAdmin(page);
  await expect(page.getByRole("link", { name: "Questions" })).toBeVisible();
});
