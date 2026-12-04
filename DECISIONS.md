# Decisions

Choices made where the spec was silent or the environment forced a deviation. Newest
decisions are appended at the end of each section.

## Needs human review

- **`content/syllabus.json` subtopics** were drafted from memory of the NTA JEE Main physics
  syllabus (reduced syllabus in force since 2024), 4-8 per unit. Please review them against the
  current NTA bulletin. Subtopic strings are used verbatim by the importer, the dev seed and the
  question generator, so renaming one means updating every question that uses it.

## Stack and tooling

- **Next.js 16.5 with Cache Components off.** `create-next-app` now enables `cacheComponents`.
  Every page here is per-user and dynamic, so classic request-time rendering is simpler and avoids
  Suspense boundaries around every cookie read. Next 16 renames `middleware.ts` to `proxy.ts`; the
  proxy only refreshes the Supabase session.
- **shadcn/ui components are written by hand** in `apps/web/components/ui/` in the shadcn style
  (`cva` + `cn`, same tokens). The shadcn CLI could not reach its registry from the build
  environment. Dialogs use the native `<dialog>` element (focus trap and Escape for free) instead of
  Radix.
- **No `next/font/google`.** It downloads fonts at build time; a system font stack keeps builds
  offline-safe.
- **Postgres client is `postgres` (postgres.js)**, with `numeric` and `bigint` parsed to JS numbers.
  All values stored in those columns (ms durations, scores, tolerances) are well within 2^53.
- **Supabase CLI local stack** runs with the services this app does not use excluded
  (`supabase start -x realtime,storage-api,imgproxy,edge-runtime,logflare,vector,supavisor,studio,mailpit,postgres-meta`).
  Plain `supabase start` works too. In environments that cannot reach `public.ecr.aws`, set
  `SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io`.
- **`supabase/seed.sql` is generated** (`pnpm --dir apps/web gen-seed`) from `content/syllabus.json`
  and `content/questions/dev_seed.json`, so `supabase db reset` gives a working question bank
  with the dev seed live. A Vitest test fails if the committed file is stale.
- **One extra index beyond section 2:** a partial unique index enforces "exactly one
  `in_progress` attempt per user" in the database too, so two racing starts cannot both succeed.
- **Typecheck runs `next typegen` first**, because `PageProps`/`LayoutProps` route types are
  generated.

## Auth

- **Sign-in runs in server actions** (email/password and the two test buttons), so the test
  account password never reaches the browser. The profile row is created (or the admin role
  granted) on every sign-in; an existing admin is never demoted.
- Passwords must be at least 8 characters.

## Testing

- **E2E isolation:** Playwright runs serially and each spec resets the test student's data
  (attempts, sets, mastery, reports, jobs) directly in Postgres before it starts.
- **"Time limit overridden to 20 s in test config"** is a second `next dev` server on port 3101
  with `TIME_LIMIT_MS=20000` (and its own `distDir`). `TIME_LIMIT_MS` is the only env override of
  `content/config.json`.

## Content and import

- **Dev seed design:** numerical questions are all medium (one per unit in 17 units); every
  numeric answer in `dev_seed.json` was computed by a script, not typed. Distractors are built
  from named mistakes, explained in each solution. The questions are original, not copied from
  past papers.
- **Diagnostic order:** syllabus order for each unit's first question, then the second question of
  the two-question units. Units never repeat back to back. The 6 numericals land mostly in the
  second half, like Section B of the real paper.
- **Re-import keeps status.** An upsert updates content but not `status`, so a question an admin
  retired stays retired. Rows with identical content are not touched, which makes repeat imports
  report "unchanged". New `ai_variant` imports start `in_review`.
- **Relative paths for `pnpm --dir apps/web import-questions <file>`** resolve against the
  directory the command was run from (`INIT_CWD`), not `apps/web`.
- **Math rendering** uses `katex.renderToString` directly in a small Markdown renderer
  (`components/math-text.tsx`) instead of `react-katex`, so it works in server components.
  Supported Markdown: paragraphs, `-`/`1.` lists, `**bold**`, `$…$`, `$$…$$`, and `\$` for a literal dollar.

## Test engine

- **The engine is a pure reducer** (`lib/engine.ts`) over an attempt snapshot; `lib/attempt.ts`
  locks the row, runs it and persists the diff. Times come from the database clock
  (`clock_timestamp()`), the same clock the worker's expiry sweep uses.
- **Idempotent repeats.** A repeated Submit, Skip, Next or Reopen whose effect is already applied
  returns 200 with the current state; anything else at the wrong position is 409 with the state.
  Heartbeats ignore a stale `position` and credit the server's current item.
- **"Submit test" is only accepted in phase `review`** (409 otherwise). Quit works anywhere.
- **Reads (`GET` and page loads) also run the expiry, time-out and reasoning auto-advance checks**
  under the lock, without crediting time.
- **Displayed time left subtracts uncredited time since the last heartbeat** (capped at 15 s,
  not while reasoning). Without it, a reload showed up to 10 s more time than the countdown had.
  Stored `elapsed_ms` still only changes on heartbeats.
- **The final reasoning autosave is accepted even if it is the request that triggers the 3-minute
  auto-advance**, so the last few words typed are not lost.
- **The client applies the state returned by each mutation** instead of a separate GET; every
  mutation returns the full current state (200, or 409 with `state`).
- **When the local countdown reaches 0, the client sends a heartbeat every second** until the
  server (which decides) reports the attempt finished.
- **Numerical answers are validated as text** (`^-?\d+(\.\d{1,4})?$`). JSON numbers are accepted
  if their plain form matches. `.5`, `5.`, `+5` and exponents are rejected with 422.

## Analysis and report (M4)

- **`analysis_status = 'running'` is set in its own short transaction before the job's main
  transaction** (a per-job `before` hook in `worker/main.py`), so the page can see it. Everything
  else (verdicts, mastery, history, question stats, report, the `assemble_set` job, job `done`)
  commits together, so a retry never double-counts. A job whose report already exists just
  marks the attempt done; a job for a deleted attempt is a no-op.
- **Live LLM calls use `messages.create` with the spec's "Return JSON only" prompts**, then parse
  the JSON and validate it with Pydantic, retrying once with the validation error appended, as
  section 5 describes. The SDK itself retries rate limits, overloads and network errors
  (`max_retries=4`, 300 s timeout). A refusal counts like invalid output.
- **Report text is one call per report** covering all tested units (`prompts/report_text.md`);
  if it fails, the mock's template sentence is used for every unit.
- **Evidence for a wrong answer with verdict `right` is 0.5** whatever the mistake type: the table
  only covers `partial` with "other" mistakes, and a right method with a wrong answer is an
  execution error.
- **The mistake breakdown counts wrong answers only.** A wrong answer with no usable explanation,
  or with `mistake_type = 'none'`, counts as `unknown`; so the bars always sum to the wrong count.
- **Method lens:** `explained` = answered items with an analysed explanation (at least 15 non-space
  characters); `right_pct` = share of `right` verdicts among the usable ones (excluding
  `insufficient`), `null` when none are usable.
- **Strengths and gaps use only units tested in this attempt.** Gaps exclude the strengths, so a
  unit never appears in both. `not_assessed` lists units with no mastery at all.
- **`question_stats` counts answered items only** (skips are not attempts at the question).
- **Mock analysis marks short text `insufficient` with `mistake_type = 'none'`.**
- **Radar axis labels wrap onto several lines**, with "(low confidence)" / "(not assessed)" on
  their own line, so all 8 axes fit at 360 px.

## Tailored sets (M5)

- **Picking runs in tiers across all slots** (weak units first): every slot first tries its own
  unit (exact difficulty, then nearest, preferring the focus skill before ignoring it); only
  then do unfilled slots use the section 6 fallbacks (seen more than 5 sets ago, same cluster,
  numerical → MCQ). Without tiers, one unit's cluster fallback took questions a later unit
  needed for itself.
- **"Not seen" vs "seen more than 5 sets ago".** The first choice is a question the user has never
  had; questions from sets older than the last 5 are the `seen_before` fallback.
- **Two fallbacks beyond the spec, both recorded in `allocation.slots[].fallbacks`:**
  `other_unit` (an unused question from any unit, same type) after the cluster fallback, and as
  a last resort `repeat_recent` (the least recently seen question, same unit, then cluster, then
  anywhere). The set only fails when the live bank has fewer than 30 questions. With the
  76-question dev seed, the third and later sets necessarily repeat questions.
- **When more than 4 strong-group units are unassessed** (e.g. a diagnostic quit early), each
  still gets one slot, taken from the middle group's spare slot, then the weak group's largest
  allocation; recorded in `allocation.rebalanced`. The weak group can then hold fewer than 18.
- **Fewer than 6 units eligible for a numerical slot:** a unit already holding one gets a second,
  if it has the room.
- **Unit history** for difficulty and skill rules uses answered items: "latest mistakes" are those
  in the newest attempt that included the unit; "most common recent mistake" looks at the last
  3 attempts. A mistake only counts with a usable verdict (right, partial or wrong).
- **Ordering** shuffles with a seed from the set id, then greedily takes the unit with the most
  questions left that differs from the previous one, so no two neighbours share a unit.
- **Job safety:** a per-user advisory lock serialises assembly; one set per source attempt
  (re-running is a no-op once it is `ready`). A short bank stores `status = 'failed'` with the
  debug object; a job that fails for good also records a failed set, which the dashboard and
  report page show as "Your next set isn't ready yet".

## Generation and admin (M6)

- **SymPy allow-list.** Beyond the spec's character set and function names: identifiers with `__`,
  a leading `_` or a Python keyword (`lambda`, `import`, ...) are rejected, as is any call to a
  name outside the function list and a number directly followed by a name (`2x`, `1e5`).
  `parse_expr` gets only Symbol/Integer/Float/Rational and the allowed functions. The check runs in
  `python -m worker.verify` as a subprocess with a 5 s timeout; the parent checks the allow-list
  first too.
- **Systems of equations** are solved for all unknowns after substituting `knowns`; the real
  solution for `target` closest to the stated answer is compared (1%).
- **MCQ option values** are read from option text (`$12.5\ \text{m}$`, `$3 \times 10^{4}$`); if
  any option is not a plain number, the option-distinctness check does not apply. The close
  option must also be the correct one. An MCQ whose correct option is not a plain number cannot
  be compared with SymPy, so it is treated like a conceptual question (two blind solves).
- **The generator's type must match the request**; otherwise the variant fails. A difficulty
  mismatch is recorded in `checks` but does not fail it.
- **A generator output that fails validation twice is discarded** (there is no valid question to
  store as `draft`). API errors fail the job so it is retried.
- **`verification` also stores the variant's `check` block**, for the review page.
- **Review edits** keep the question `in_review`; edit re-validates with the import schema.
  Approve → `live`, Reject → `retired`.
- **Labels page:** agreement rate = share of reviewed explanations where the admin's verdict equals
  the model's (shown alongside verdict + mistake agreement). Only explanations not yet reviewed are
  sampled.
- **Flags page** can dismiss flags (an in-review flagged question goes back live) or retire the
  question.
- **Jobs page Retry** resets `tries` to 0 and, for analysis jobs, `analysis_status` to pending.

## Deployment (M7)

- **The worker image is built from the repository root** (`docker build -f worker/Dockerfile .`)
  so it can include `content/`; `CONTENT_DIR=/app/content`. It installs dependencies from
  `uv.lock` with `--frozen --no-dev` and runs as a non-root user. Verified to build and start
  here; the sandbox needed its proxy CA added through a separate, uncommitted Dockerfile copy.
- **Prepared statements are turned off when `DATABASE_URL` uses port 6543** (Supabase's
  transaction pooler, the usual choice for Vercel functions). The worker should use the direct or
  session-pooler URL (port 5432), because it relies on transactions spanning several statements
  and an advisory lock.
- **The 5 live-mode runs are not done in this build** (agreed scope); README section "Live smoke
  test" lists the steps and checks.

## Free hosting

- **The worker can run on GitHub Actions** (`--drain` mode: exit after 3 empty polls, at most
  20 minutes per run). The website dispatches the workflow after the transaction that finishes
  an attempt commits (and after an admin retries a job); a 10-minute schedule is the backstop.
  The `concurrency` group keeps one run at a time. Reports take about 1–2 minutes instead of
  seconds, the trade-off for not paying for an always-on container.
- **The one-click test logins create their account on first use** through the admin API, for
  hosted projects where `seed-test-users` cannot be run.
