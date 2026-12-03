import Link from "next/link";
import { signOut } from "@/app/login/actions";
import { Button } from "@/components/ui/button";
import type { Profile } from "@/lib/auth";

export function SiteHeader({ profile }: { profile: Profile }) {
  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <Link href="/dashboard" className="font-semibold">
          JEE Physics Practice
        </Link>
        <nav className="flex flex-1 flex-wrap items-center gap-3 text-sm">
          <Link href="/dashboard" className="text-muted-foreground hover:text-foreground">
            Dashboard
          </Link>
          {profile.role === "admin" && (
            <>
              <Link href="/admin/review" className="text-muted-foreground hover:text-foreground">
                Review
              </Link>
              <Link href="/admin/questions" className="text-muted-foreground hover:text-foreground">
                Questions
              </Link>
              <Link href="/admin/labels" className="text-muted-foreground hover:text-foreground">
                Labels
              </Link>
              <Link href="/admin/flags" className="text-muted-foreground hover:text-foreground">
                Flags
              </Link>
              <Link href="/admin/jobs" className="text-muted-foreground hover:text-foreground">
                Jobs
              </Link>
            </>
          )}
        </nav>
        <span className="hidden text-sm text-muted-foreground sm:inline">{profile.email}</span>
        <form action={signOut}>
          <Button type="submit" variant="ghost" size="sm">
            Sign out
          </Button>
        </form>
      </div>
    </header>
  );
}
