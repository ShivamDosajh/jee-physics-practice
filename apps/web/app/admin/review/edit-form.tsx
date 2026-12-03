"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { editQuestion, type EditState } from "./actions";

export type EditableQuestion = {
  id: string;
  type: "mcq" | "numerical";
  subtopic: string;
  subtopics: string[];
  stem: string;
  options: { id: string; text: string }[] | null;
  correct_option: string | null;
  numeric_answer: number | null;
  tolerance: number;
  solution: string;
  difficulty: string;
  skill: string;
};

export function EditForm({ q }: { q: EditableQuestion }) {
  const [state, action, pending] = useActionState<EditState, FormData>(editQuestion, {});
  const f = (name: string) => `${name}-${q.id}`;
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="id" value={q.id} />
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor={f("subtopic")}>Subtopic</Label>
          <Select id={f("subtopic")} name="subtopic" defaultValue={q.subtopic}>
            {q.subtopics.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={f("difficulty")}>Difficulty</Label>
          <Select id={f("difficulty")} name="difficulty" defaultValue={q.difficulty}>
            <option>easy</option>
            <option>medium</option>
            <option>hard</option>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={f("skill")}>Skill</Label>
          <Select id={f("skill")} name="skill" defaultValue={q.skill}>
            <option>conceptual</option>
            <option>numerical</option>
            <option>graphical</option>
            <option>experimental</option>
          </Select>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={f("stem")}>Stem</Label>
        <Textarea id={f("stem")} name="stem" defaultValue={q.stem} rows={4} />
      </div>
      {q.type === "mcq" ? (
        <>
          {(q.options ?? []).map((o) => (
            <div key={o.id} className="flex flex-col gap-1">
              <Label htmlFor={f(`option_${o.id}`)}>Option {o.id}</Label>
              <Input id={f(`option_${o.id}`)} name={`option_${o.id}`} defaultValue={o.text} />
            </div>
          ))}
          <div className="flex flex-col gap-1">
            <Label htmlFor={f("correct")}>Correct option</Label>
            <Select id={f("correct")} name="correct_option" defaultValue={q.correct_option ?? "A"}>
              {["A", "B", "C", "D"].map((o) => (
                <option key={o}>{o}</option>
              ))}
            </Select>
          </div>
        </>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor={f("numeric")}>Numeric answer</Label>
            <Input id={f("numeric")} name="numeric_answer" defaultValue={q.numeric_answer ?? ""} inputMode="decimal" />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={f("tol")}>Tolerance</Label>
            <Input id={f("tol")} name="tolerance" defaultValue={q.tolerance} inputMode="decimal" />
          </div>
        </div>
      )}
      <div className="flex flex-col gap-1">
        <Label htmlFor={f("solution")}>Solution</Label>
        <Textarea id={f("solution")} name="solution" defaultValue={q.solution} rows={5} />
      </div>
      {state.errors && (
        <ul role="alert" className="list-disc pl-5 text-sm text-destructive">
          {state.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {state.ok && <p className="text-sm text-success">Saved.</p>}
      <Button type="submit" disabled={pending} className="self-start">
        Save changes
      </Button>
    </form>
  );
}
