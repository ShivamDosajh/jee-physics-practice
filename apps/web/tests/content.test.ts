import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import diagnostic from "../../../content/diagnostic.json";
import devSeed from "../../../content/questions/dev_seed.json";
import syllabus from "../../../content/syllabus.json";
import config from "../../../content/config.json";
import { validateQuestionFile, type QuestionImport } from "@/lib/question-schema";
import { buildSeedSql } from "@/lib/seed-sql";

const repoRoot = path.resolve(__dirname, "../../..");
const byId = new Map((devSeed as QuestionImport[]).map((q) => [q.external_id, q]));

describe("syllabus", () => {
  it("has 19 units in 8 clusters with 4-10 subtopics each", () => {
    expect(syllabus.units).toHaveLength(19);
    expect(syllabus.clusters).toHaveLength(8);
    for (const u of syllabus.units) {
      expect(u.subtopics.length).toBeGreaterThanOrEqual(4);
      expect(u.subtopics.length).toBeLessThanOrEqual(10);
    }
    expect(syllabus.units.reduce((s, u) => s + u.diagnostic_qs, 0)).toBe(30);
  });
});

describe("dev seed", () => {
  it("validates against the import schema", () => {
    const res = validateQuestionFile(devSeed);
    expect(res.ok ? [] : res.errors).toEqual([]);
  });

  it("has 76 questions, 4 per unit: 1 easy, 2 medium, 1 hard", () => {
    expect(devSeed).toHaveLength(76);
    for (const u of syllabus.units) {
      const qs = (devSeed as QuestionImport[]).filter((q) => q.unit_id === u.id);
      expect(qs.map((q) => q.difficulty).sort()).toEqual(["easy", "hard", "medium", "medium"]);
    }
  });

  it("has numerical questions in at least 12 units, all dev_seed, text-only", () => {
    const units = new Set((devSeed as QuestionImport[]).filter((q) => q.type === "numerical").map((q) => q.unit_id));
    expect(units.size).toBeGreaterThanOrEqual(12);
    for (const q of devSeed as QuestionImport[]) {
      expect(q.source_kind).toBe("dev_seed");
      expect(q.figure_url ?? null).toBeNull();
    }
  });
});

describe("diagnostic", () => {
  const qs = diagnostic.map((id) => byId.get(id)!);

  it("lists 30 distinct dev-seed questions", () => {
    expect(diagnostic).toHaveLength(config.questions_per_test);
    expect(new Set(diagnostic).size).toBe(30);
    expect(qs.every(Boolean)).toBe(true);
  });

  it("matches the per-unit blueprint", () => {
    for (const u of syllabus.units) {
      expect(qs.filter((q) => q.unit_id === u.id).length, u.id).toBe(u.diagnostic_qs);
    }
  });

  it("has exactly 6 numerical questions: one each from U02/U04, U05, U08, U12, U14, U16", () => {
    const numUnits = qs.filter((q) => q.type === "numerical").map((q) => q.unit_id);
    expect(numUnits).toHaveLength(config.numerical_per_test);
    expect(numUnits.filter((u) => u === "U02" || u === "U04")).toHaveLength(1);
    for (const u of ["U05", "U08", "U12", "U14", "U16"]) expect(numUnits.filter((x) => x === u)).toHaveLength(1);
  });

  it("never puts two questions from the same unit next to each other", () => {
    for (let i = 1; i < qs.length; i++) expect(qs[i].unit_id).not.toBe(qs[i - 1].unit_id);
  });
});

describe("seed.sql", () => {
  it("is up to date with syllabus.json and dev_seed.json (run `pnpm gen-seed`)", () => {
    const committed = fs.readFileSync(path.join(repoRoot, "supabase/seed.sql"), "utf8");
    expect(committed).toBe(buildSeedSql(repoRoot));
  });
});
