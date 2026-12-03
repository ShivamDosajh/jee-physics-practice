import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { answerCurrent, currentQuestionNumber, loginAsTestStudent, resetUser, skipCurrent, sql, startDiagnostic } from "./helpers";

const repoRoot = path.resolve(__dirname, "../../..");
const seed: { external_id: string; solution: string }[] = JSON.parse(
  fs.readFileSync(path.join(repoRoot, "content/questions/dev_seed.json"), "utf8"),
);
const diagnostic: string[] = JSON.parse(fs.readFileSync(path.join(repoRoot, "content/diagnostic.json"), "utf8"));
/** Distinctive solution snippets, raw and JSON-escaped, for the leak check. */
const solutionSnippets = seed
  .filter((q) => diagnostic.includes(q.external_id))
  .flatMap((q) => {
    const s = q.solution.slice(0, 48);
    return [s, JSON.stringify(s).slice(1, -1)];
  });

const EXPLANATIONS = [
  "Used conservation of energy: mgh equals half k x squared, then solved for x.",
  "Applied the lens maker formula and took the ratio, maybe a calculation slip at the end.",
  "Newton's second law on both masses and added the equations to get the acceleration.",
  "guessed",
];

test("diagnostic: answer 20, skip 10, reopen 2 from review, submit; no answers leak", async ({ page }) => {
  test.setTimeout(300_000);
  await resetUser("student@test.local");

  const leaks: string[] = [];
  page.on("response", async (res) => {
    if (!res.url().includes("/api/")) return;
    const body = await res.text().catch(() => "");
    for (const bad of ["correct_option", "\"solution\"", "is_correct", "\"marks\"", ...solutionSnippets]) {
      if (body.includes(bad)) leaks.push(`${res.url()} contains ${bad.slice(0, 30)}`);
    }
  });
  const checkHtml = async () => {
    const html = await page.content();
    for (const bad of ["correct_option", ...solutionSnippets]) {
      if (html.includes(bad)) leaks.push(`page HTML contains ${bad.slice(0, 30)}`);
    }
  };

  await loginAsTestStudent(page);
  await startDiagnostic(page);
  await checkHtml();

  // Skip every third question (10 in total), answer the other 20 with explanations.
  for (let n = 1; n <= 30; n++) {
    await expect(page.getByText(`Question ${n} of 30`)).toBeVisible();
    if (n % 3 === 0) {
      await skipCurrent(page);
    } else {
      await answerCurrent(page, EXPLANATIONS[n % EXPLANATIONS.length], { key: (["1", "2", "3", "4"] as const)[n % 4] });
    }
    if (n === 2) {
      // The reload check sees the page as the server renders it mid-test.
      await page.reload();
      await checkHtml();
    }
  }

  await expect(page.getByText("You've seen all 30 questions.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Open question/ })).toHaveCount(10);
  await checkHtml();

  // Reopen 2 skipped questions and answer them.
  for (const pos of [3, 30]) {
    await page.getByRole("button", { name: `Open question ${pos}`, exact: true }).click();
    await expect(page.getByText(`Question ${pos} of 30`)).toBeVisible();
    expect(await currentQuestionNumber(page)).toBe(pos);
    await answerCurrent(page, "Revisited: used the standard formula for this one.");
    await expect(page.getByText("You've seen all 30 questions.")).toBeVisible();
  }
  await expect(page.getByRole("button", { name: /^Open question/ })).toHaveCount(8);

  await page.getByRole("button", { name: "Submit test" }).click();
  await expect(page.getByTestId("confirm-answered")).toHaveText("22");
  await expect(page.getByTestId("confirm-skipped")).toHaveText("8");
  await page.getByRole("dialog").getByRole("button", { name: "Submit test" }).click();
  await expect(page).toHaveURL(/\/report\//);

  const attemptId = page.url().split("/report/")[1];
  const [a] = await sql`select status, score from attempts where id = ${attemptId}`;
  expect(a.status).toBe("submitted");
  const states = await sql`select state, count(*)::int as n from attempt_items where attempt_id = ${attemptId} group by 1 order by 1`;
  expect(states).toEqual([
    { state: "answered", n: 22 },
    { state: "skipped", n: 8 },
  ]);
  const reasons = await sql`
    select count(*)::int as n from reasoning_entries r join attempt_items i on i.id = r.attempt_item_id
    where i.attempt_id = ${attemptId} and length(r.text) > 0`;
  expect(reasons[0].n).toBe(22);
  const [{ n: jobs }] = await sql`select count(*)::int as n from jobs where type = 'analyze_attempt' and payload->>'attempt_id' = ${attemptId}`;
  expect(jobs).toBe(1);

  expect(leaks).toEqual([]);

  // Mock-mode analysis: the report appears within 10 s of finishing.
  await expect(page.getByTestId("radar")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("review-item")).toHaveCount(30);
  await expect(page.getByTestId("score")).toHaveText(`${a.score} / 120`);
  const [r] = await sql`select json from reports where attempt_id = ${attemptId}`;
  const h = r.json.headline;
  expect(h.correct + h.wrong + h.skipped + h.not_reached).toBe(30);
  expect([h.correct + h.wrong, h.skipped]).toEqual([22, 8]);
  const [{ n: masteryRows }] = await sql`select count(*)::int as n from mastery m join attempts a on a.user_id = m.user_id where a.id = ${attemptId}`;
  expect(masteryRows).toBe(19);

  // Filters and the accordion.
  await page.getByRole("button", { name: /^Skipped \(8\)/ }).click();
  await expect(page.getByTestId("review-item")).toHaveCount(8);
  await page.getByRole("button", { name: /^All \(30\)/ }).click();
  await page.getByTestId("review-item").first().locator("summary").first().click();
  await expect(page.getByText("Full solution").first()).toBeVisible();

  // The next set becomes ready; start it and see question 1.
  const next = page.getByRole("button", { name: "Start your next 30" });
  await expect(next).toBeVisible({ timeout: 20_000 });
  await next.click();
  await expect(page).toHaveURL(/\/test\//);
  await expect(page.getByText("Question 1 of 30")).toBeVisible();
  const [set2] = await sql`
    select s.seq, s.kind, s.status, s.allocation is not null as has_debug from test_sets s
    join attempts a on a.set_id = s.id where a.id = ${page.url().split("/test/")[1]}`;
  expect(set2).toEqual({ seq: 2, kind: "tailored", status: "ready", has_debug: true });
});
