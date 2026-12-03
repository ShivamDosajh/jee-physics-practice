import { expect, test } from "@playwright/test";
import { loginAsTestAdmin } from "./helpers";

test("admin sees the bank grid, filters, and import validation", async ({ page }) => {
  await loginAsTestAdmin(page);
  await page.goto("/admin/questions");
  await expect(page.getByRole("heading", { name: "Live questions per unit" })).toBeVisible();
  await page.getByLabel("Unit").selectOption("U05");
  await page.getByLabel("Source").selectOption("dev_seed"); // generated variants may exist too
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page.getByTestId("question-row")).toHaveCount(4);
  await expect(page.locator(".katex").first()).toBeVisible();

  await page.getByLabel("Or paste a JSON array").fill('[{"external_id": "x"}]');
  await page.getByRole("button", { name: "Validate and import" }).click();
  await expect(page.locator("ul[role=alert]")).toContainText("unit_id");
});
