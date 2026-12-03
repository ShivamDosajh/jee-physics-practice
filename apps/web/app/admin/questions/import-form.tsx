"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { importQuestionsAction, type ImportState } from "./actions";

export function ImportForm() {
  const [state, action, pending] = useActionState<ImportState, FormData>(importQuestionsAction, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <Label htmlFor="import-file">Question file (.json)</Label>
        <Input id="import-file" name="file" type="file" accept="application/json,.json" />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="import-json">Or paste a JSON array</Label>
        <Textarea id="import-json" name="json" className="font-mono text-xs" placeholder='[{"external_id": "...", ...}]' />
      </div>
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? "Importing…" : "Validate and import"}
      </Button>
      {state.message && (
        <p role="status" className="text-sm text-success">
          {state.message}
        </p>
      )}
      {state.errors && (
        <ul role="alert" className="max-h-48 overflow-auto text-sm text-destructive">
          {state.errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      )}
    </form>
  );
}
