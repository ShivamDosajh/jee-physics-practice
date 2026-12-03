"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { ensureProfile, TEST_ADMIN_EMAIL, TEST_STUDENT_EMAIL } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";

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
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    return { error: "Test account not found. Run `pnpm --dir apps/web seed-test-users` first." };
  }
  await finishSignIn(data.user);
  return {};
}

export async function signOut() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/");
}
