import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { LoginForm } from "./login-form";

export default async function LoginPage() {
  if (await getSessionUser()) redirect("/dashboard");
  const showTestLogin = (process.env.ENABLE_TEST_LOGIN ?? "true") !== "false";
  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <LoginForm showTestLogin={showTestLogin} />
    </main>
  );
}
