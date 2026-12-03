/**
 * Generates supabase/seed.sql from content/syllabus.json (clusters and units) and
 * content/questions/dev_seed.json (dev-seed questions, status live).
 * Run: pnpm --dir apps/web gen-seed. A Vitest test checks the committed file is current.
 */
import fs from "node:fs";
import path from "node:path";
import { buildSeedSql } from "../lib/seed-sql";

const repoRoot = path.resolve(__dirname, "../../..");
const out = path.join(repoRoot, "supabase/seed.sql");
fs.writeFileSync(out, buildSeedSql(repoRoot));
console.log(`wrote ${path.relative(process.cwd(), out)}`);
