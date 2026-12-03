import "server-only";
import { notFound, redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const TEST_STUDENT_EMAIL = "student@test.local";
export const TEST_ADMIN_EMAIL = "admin@test.local";

export type Profile = {
  id: string;
  email: string;
  class_level: "11" | "12" | "dropper" | null;
  role: "student" | "admin";
};

export type SessionUser = { id: string; email: string };

export function isAdminEmail(email: string): boolean {
  const e = email.trim().toLowerCase();
  if (e === TEST_ADMIN_EMAIL) return true;
  const list = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(e);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user || !data.user.email) return null;
  return { id: data.user.id, email: data.user.email };
}

/**
 * Creates the profile on first sign-in, and grants the admin role to the test admin
 * and to ADMIN_EMAILS. An existing admin is never demoted here.
 */
export async function ensureProfile(user: SessionUser): Promise<Profile> {
  const role = isAdminEmail(user.email) ? "admin" : "student";
  const [profile] = await sql<Profile[]>`
    insert into profiles (id, email, role) values (${user.id}, ${user.email}, ${role})
    on conflict (id) do update set
      email = excluded.email,
      role = case when excluded.role = 'admin' then 'admin' else profiles.role end
    returning id, email, class_level, role`;
  return profile;
}

export async function getProfile(userId: string): Promise<Profile | null> {
  const [profile] = await sql<Profile[]>`
    select id, email, class_level, role from profiles where id = ${userId}`;
  return profile ?? null;
}

/** For pages: redirects to /login when signed out and to /onboarding until a class is picked. */
export async function requireUser(opts: { allowNoClass?: boolean } = {}): Promise<Profile> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const profile = (await getProfile(user.id)) ?? (await ensureProfile(user));
  if (!opts.allowNoClass && !profile.class_level) redirect("/onboarding");
  return profile;
}

/** For admin pages: anyone who is not an admin gets a 404. */
export async function requireAdmin(): Promise<Profile> {
  const user = await getSessionUser();
  if (!user) notFound();
  const profile = await getProfile(user.id);
  if (!profile || profile.role !== "admin") notFound();
  return profile;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
  }
}

/** For route handlers: throws a 401 HttpError when signed out. */
export async function requireApiUser(): Promise<Profile> {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Not signed in");
  return (await getProfile(user.id)) ?? (await ensureProfile(user));
}

export async function requireApiAdmin(): Promise<Profile> {
  const profile = await requireApiUser();
  if (profile.role !== "admin") throw new HttpError(404, "Not found");
  return profile;
}

/** Wraps a route handler so HttpErrors become JSON responses. */
export function handleApiError(err: unknown): NextResponse {
  if (err instanceof HttpError) {
    return NextResponse.json(err.body ?? { error: err.message }, { status: err.status });
  }
  console.error(err);
  return NextResponse.json({ error: "Internal error" }, { status: 500 });
}
