/**
 * Creates (or updates) student@test.local and admin@test.local with TEST_ACCOUNT_PASSWORD
 * through the Supabase admin API, with email_confirm: true. Safe to run repeatedly.
 */
import "./load-env";
import { createClient } from "@supabase/supabase-js";

const accounts = ["student@test.local", "admin@test.local"];

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  const password = process.env.TEST_ACCOUNT_PASSWORD || "test-password-123";
  const admin = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  const existing = new Map<string, string>();
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    for (const u of data.users) if (u.email) existing.set(u.email.toLowerCase(), u.id);
    if (data.users.length < 1000) break;
  }

  for (const email of accounts) {
    const id = existing.get(email);
    if (id) {
      const { error } = await admin.auth.admin.updateUserById(id, { password, email_confirm: true });
      if (error) throw error;
      console.log(`updated ${email}`);
    } else {
      const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) throw error;
      console.log(`created ${email}`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
