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
