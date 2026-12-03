"use client";

import { useActionState, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { emailAuth, testLogin, type LoginState } from "./actions";

export function LoginForm({ showTestLogin }: { showTestLogin: boolean }) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [state, formAction, pending] = useActionState<LoginState, FormData>(emailAuth, {});
  const [testError, setTestError] = useState<string>();
  const [testPending, startTest] = useTransition();

  const runTestLogin = (kind: "student" | "admin") =>
    startTest(async () => {
      const res = await testLogin(kind);
      if (res?.error) setTestError(res.error);
    });

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>{mode === "signin" ? "Sign in" : "Create account"}</CardTitle>
        <CardDescription>Use your email and a password. No codes or verification emails.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <form action={formAction} className="flex flex-col gap-4">
          <input type="hidden" name="mode" value={mode} />
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" autoComplete="email" required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              minLength={8}
              required
            />
          </div>
          {state.error && (
            <p role="alert" className="text-sm text-destructive">
              {state.error}
            </p>
          )}
          <Button type="submit" disabled={pending}>
            {mode === "signin" ? "Sign in" : "Create account"}
          </Button>
        </form>
        <Button variant="link" onClick={() => setMode(mode === "signin" ? "signup" : "signin")}>
          {mode === "signin" ? "New here? Create account" : "Have an account? Sign in"}
        </Button>
        {showTestLogin && (
          <div className="flex flex-col gap-2 border-t pt-4">
            <p className="text-xs text-muted-foreground">Local testing</p>
            <Button variant="outline" disabled={testPending} onClick={() => runTestLogin("student")}>
              Log in as test student
            </Button>
            <Button variant="outline" disabled={testPending} onClick={() => runTestLogin("admin")}>
              Log in as test admin
            </Button>
            {testError && (
              <p role="alert" className="text-sm text-destructive">
                {testError}
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
