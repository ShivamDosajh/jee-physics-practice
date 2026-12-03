import { afterAll, describe, expect, it } from "vitest";
import devSeed from "../../../content/questions/dev_seed.json";
import { importQuestions } from "@/lib/import-questions";
import { createSqlClient } from "@/lib/sql-client";

// Integration test: needs local Supabase running (`supabase start`).
const sql = createSqlClient(process.env.DATABASE_URL, 2);
afterAll(() => sql.end());

const sample = {
  external_id: "vitest-import-1",
  unit_id: "U02",
  subtopic: "Projectile motion",
  type: "numerical",
  stem: "Range of a projectile at $45^\\circ$ with $u = 10$ m/s?",
  options: null,
  correct_option: null,
  numeric_answer: 10,
  tolerance: 0,
  solution: "$R = u^2/g = 10$ m.",
  difficulty: "easy",
  skill: "numerical",
  source_kind: "pyq",
  source_year: 2024,
  source_shift: "1 Feb, shift 2",
  figure_url: null,
};

describe("importQuestions", () => {
  it("is idempotent and upserts on external_id", async () => {
    await sql`delete from questions where external_id = ${sample.external_id}`;
    expect(await importQuestions(sql, [sample])).toEqual({ ok: true, inserted: 1, updated: 0, unchanged: 0 });
    expect(await importQuestions(sql, [sample])).toEqual({ ok: true, inserted: 0, updated: 0, unchanged: 1 });
    expect(await importQuestions(sql, [{ ...sample, numeric_answer: 11 }])).toEqual({
      ok: true,
      inserted: 0,
      updated: 1,
      unchanged: 0,
    });
    const rows = await sql`select status, numeric_answer from questions where external_id = ${sample.external_id}`;
    expect(rows).toEqual([{ status: "live", numeric_answer: 11 }]);
    await sql`delete from questions where external_id = ${sample.external_id}`;
  });

  it("re-importing the dev seed changes nothing", async () => {
    const res = await importQuestions(sql, devSeed);
    expect(res).toEqual({ ok: true, inserted: 0, updated: 0, unchanged: 76 });
  });

  it("rejects an invalid file without writing anything", async () => {
    const res = await importQuestions(sql, [{ ...sample, unit_id: "U99" }]);
    expect(res.ok).toBe(false);
  });
});
