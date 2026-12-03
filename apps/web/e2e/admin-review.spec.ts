import { expect, test } from "@playwright/test";
import { loginAsTestAdmin, sql } from "./helpers";

async function waitFor<T>(fn: () => Promise<T | null | undefined>, timeoutMs = 30_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 500));
  }
}

test("generated variants reach review; approve, edit and reject them", async ({ page }) => {
  test.setTimeout(240_000);
  // Let top-up jobs queued by earlier specs finish, then move their variants out of the way.
  await waitFor(async () => {
    const [{ n }] = await sql`select count(*)::int as n from jobs where type = 'generate_variants' and status in ('queued', 'running') and run_after <= now()`;
    return n === 0;
  }, 180_000);
  await sql`update questions set status = 'retired' where source_kind = 'ai_variant' and status in ('in_review', 'draft')`;
  const [{ id: jobId }] = await sql`
    insert into jobs (type, payload) values ('generate_variants', ${sql.json({ unit_id: "U02", difficulty: "medium", type: "numerical", count: 3 })})
    returning id`;
  await waitFor(async () => {
    const [j] = await sql`select status from jobs where id = ${jobId}`;
    return j.status === "done";
  });
  const variants = await sql<{ id: string; status: string }[]>`
    select id, status from questions where source_kind = 'ai_variant' and status = 'in_review' order by created_at, id`;
  expect(variants).toHaveLength(3);

  await loginAsTestAdmin(page);
  await page.goto("/admin/review");
  await expect(page.getByTestId("review-card")).toHaveCount(3);
  await expect(page.getByTestId("review-card").first().getByText("Passed")).toBeVisible();
  await expect(page.getByTestId("review-card").first().getByText("Seed question")).toBeVisible();

  // Approve the first.
  await page.getByTestId("review-card").first().getByRole("button", { name: "Approve" }).click();
  await expect(page.getByTestId("review-card")).toHaveCount(2);
  const [approved] = await sql`select status from questions where id = ${variants[0].id}`;
  expect(approved.status).toBe("live");

  // Edit the next one: an unpaired $ is rejected, a valid change is saved.
  const card = page.getByTestId("review-card").first();
  await card.getByText("Edit", { exact: true }).click();
  const stem = card.getByLabel("Stem");
  await stem.fill("A cart moves $5 m. Unpaired dollar.");
  await card.getByRole("button", { name: "Save changes" }).click();
  await expect(card.getByRole("alert")).toContainText("Unpaired $");
  await stem.fill("An edited stem: a body accelerates at $2\\ \\text{m/s}^2$ from rest for $3$ s. How far does it go?");
  await card.getByRole("button", { name: "Save changes" }).click();
  await expect(card.getByText("Saved.")).toBeVisible();
  const [edited] = await sql`select stem, status from questions where id = ${variants[1].id}`;
  expect(edited.stem).toContain("An edited stem");
  expect(edited.status).toBe("in_review");

  // Reject it.
  await card.getByRole("button", { name: "Reject" }).click();
  await expect(page.getByTestId("review-card")).toHaveCount(1);
  const [rejected] = await sql`select status from questions where id = ${variants[1].id}`;
  expect(rejected.status).toBe("retired");

  // Leave the bank as it was.
  await sql`update questions set status = 'retired' where id in ${sql(variants.map((v) => v.id))}`;
});

test("jobs page retries a failed job; labels and flags pages load", async ({ page }) => {
  const [{ id }] = await sql`
    insert into jobs (type, payload, status, tries, last_error)
    values ('analyze_attempt', ${sql.json({ attempt_id: "00000000-0000-0000-0000-000000000000" })}, 'failed', 3, 'Boom: test error')
    returning id`;
  await loginAsTestAdmin(page);
  await page.goto("/admin/jobs");
  const card = page.getByTestId("job-card").filter({ hasText: `#${id} analyze_attempt` });
  await expect(card.getByText("Boom: test error")).toBeVisible();
  await card.getByRole("button", { name: "Retry" }).click();
  await expect(card).toHaveCount(0);
  // The worker picks it up again; the attempt does not exist, so it completes as a no-op.
  await waitFor(async () => {
    const [j] = await sql`select status from jobs where id = ${id}`;
    return j.status === "done";
  });

  await page.goto("/admin/labels");
  await expect(page.getByRole("heading", { name: "Explanation labels" })).toBeVisible();
  const labelCards = page.getByTestId("label-card");
  if (await labelCards.count()) {
    await labelCards.first().getByRole("button", { name: "Confirm" }).click();
    await expect(page.getByTestId("agreement")).toHaveText(/\d+%/);
  }
  await page.goto("/admin/flags");
  await expect(page.getByRole("heading", { name: "Flagged questions" })).toBeVisible();
});
