/**
 * Imports a question file (JSON array, spec section 3): validates every item with Zod and
 * upserts on external_id. Usage: pnpm --dir apps/web import-questions <file.json>
 * Relative paths resolve from the directory you ran the command in.
 */
import "../apps/web/scripts/load-env";
import fs from "node:fs";
import path from "node:path";
import { importQuestions } from "../apps/web/lib/import-questions";
import { createSqlClient } from "../apps/web/lib/sql-client";

async function main() {
  const arg = process.argv[2];
  if (!arg) {
    console.error("Usage: pnpm --dir apps/web import-questions <file.json>");
    process.exit(2);
  }
  const file = path.resolve(process.env.INIT_CWD ?? process.cwd(), arg);
  const data: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
  const sql = createSqlClient(undefined, 1);
  try {
    const res = await importQuestions(sql, data);
    if (!res.ok) {
      console.error(`Validation failed for ${file}:`);
      for (const e of res.errors) console.error(`  ${e}`);
      process.exitCode = 1;
      return;
    }
    console.log(`Imported ${file}: ${res.inserted} inserted, ${res.updated} updated, ${res.unchanged} unchanged`);
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
