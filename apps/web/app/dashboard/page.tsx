import { SiteHeader } from "@/components/site-header";
import { requireUser } from "@/lib/auth";

export default async function DashboardPage() {
  const profile = await requireUser();
  return (
    <>
      <SiteHeader profile={profile} />
      <main className="mx-auto w-full max-w-5xl flex-1 p-4">
        <h1 className="text-2xl font-bold">Dashboard</h1>
      </main>
    </>
  );
}
