"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { ensureProfile, TEST_ADMIN_EMAIL, TEST_STUDENT_EMAIL } from "@/lib/auth";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";

export type LoginState = { error?: string };

const credentials = z.object({
  email: z.email("Enter a valid email address").max(254),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  mode: z.enum(["signin", "signup"]),
});

async function finishSignIn(user: { id: string; email?: string }) {
  const profile = await ensureProfile({ id: user.id, email: user.email ?? "" });
  redirect(profile.class_level ? "/dashboard" : "/onboarding");
}

export async function emailAuth(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = credentials.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    mode: formData.get("mode"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const { email, password, mode } = parsed.data;
  const supabase = await createSupabaseServerClient();

  if (mode === "signup") {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) return { error: error.message };
    if (!data.session || !data.user) {
      return { error: "Account created, but sign-in needs email confirmation, which should be off. Check Supabase Auth settings." };
    }
    await finishSignIn(data.user);
  } else {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) return { error: "Wrong email or password." };
    await finishSignIn(data.user);
  }
  return {};
}

export async function testLogin(kind: "student" | "admin"): Promise<LoginState> {
  if (process.env.ENABLE_TEST_LOGIN === "false") return { error: "Test login is disabled." };
  const email = kind === "admin" ? TEST_ADMIN_EMAIL : TEST_STUDENT_EMAIL;
  const password = process.env.TEST_ACCOUNT_PASSWORD || "test-password-123";
  const supabase = await createSupabaseServerClient();
  let { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    // First use on a fresh project: create the account (already confirmed), then sign in.
    // Same result as `pnpm --dir apps/web seed-test-users`, for deployments where that can't run.
    const created = await createSupabaseAdminClient().auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error && !/already/i.test(created.error.message)) {
      return { error: `Couldn't create the test account: ${created.error.message}` };
    }
    ({ data, error } = await supabase.auth.signInWithPassword({ email, password }));
  }
  if (error || !data.user) {
    return { error: "Test account sign-in failed. Check TEST_ACCOUNT_PASSWORD or run `pnpm --dir apps/web seed-test-users`." };
  }
  await finishSignIn(data.user);
  return {};
}

export async function signOut() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/");
}
