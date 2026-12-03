-- JEE Physics Adaptive Practice: initial schema (spec section 2).
-- All tables have RLS enabled with no policies (deny all). The browser never
-- queries tables directly; the web server and worker connect with privileged
-- credentials, which bypass RLS.

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  email text not null,
  class_level text check (class_level in ('11','12','dropper')),
  role text not null default 'student' check (role in ('student','admin')),
  created_at timestamptz default now()
);

create table clusters (id text primary key, name text not null, sort int not null);
create table units (
  id text primary key,               -- 'U01'..'U19'
  name text not null,
  cluster_id text not null references clusters,
  class_level int not null check (class_level in (11,12)),
  sort int not null
);

create table questions (
  id uuid primary key default gen_random_uuid(),
  unit_id text not null references units,
  external_id text unique,          -- stable id from import files
  subtopic text not null,
  type text not null check (type in ('mcq','numerical')),
  stem text not null,                -- Markdown + LaTeX ($...$, $$...$$)
  options jsonb,                     -- mcq: [{"id":"A","text":"..."}, ... 4 items]
  correct_option text check (correct_option in ('A','B','C','D')),
  numeric_answer numeric,
  tolerance numeric not null default 0,
  solution text not null,            -- full worked solution, Markdown + LaTeX
  difficulty text not null check (difficulty in ('easy','medium','hard')),
  skill text not null check (skill in ('conceptual','numerical','graphical','experimental')),
  source_kind text not null check (source_kind in ('pyq','ai_variant','dev_seed')),
  source_year int, source_shift text,
  seed_question_id uuid references questions,
  figure_url text,
  status text not null default 'draft' check (status in ('draft','in_review','live','retired')),
  verification jsonb,                -- section 7 output
  created_at timestamptz default now(), updated_at timestamptz default now(),
  check ((type = 'mcq' and options is not null and correct_option is not null)
      or (type = 'numerical' and numeric_answer is not null))
);
create index on questions (unit_id, difficulty, type, status);

create table question_stats (
  question_id uuid primary key references questions,
  attempts int not null default 0, correct int not null default 0,
  total_time_ms bigint not null default 0,
  option_counts jsonb not null default '{}'
);
create table question_flags (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references questions,
  user_id uuid not null references profiles,
  reason text not null, created_at timestamptz default now(),
  unique (question_id, user_id)
);

create table test_sets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles,
  kind text not null check (kind in ('diagnostic','tailored')),
  seq int not null,                  -- 1 = diagnostic, 2, 3, ...
  status text not null default 'assembling' check (status in ('assembling','ready','failed')),
  source_attempt_id uuid,            -- the attempt this set was built from
  allocation jsonb,                  -- debug output of section 6
  created_at timestamptz default now(),
  unique (user_id, seq)
);
create table test_set_items (
  set_id uuid references test_sets on delete cascade,
  position int not null check (position between 1 and 30),
  question_id uuid not null references questions,
  primary key (set_id, position), unique (set_id, question_id)
);

create table attempts (
  id uuid primary key default gen_random_uuid(),
  set_id uuid not null unique references test_sets,
  user_id uuid not null references profiles,
  status text not null default 'in_progress'
    check (status in ('in_progress','submitted','timed_out','quit','expired')),
  phase text not null default 'question' check (phase in ('question','reasoning','review')),
  current_position int not null default 1,
  reasoning_started_at timestamptz,
  elapsed_ms bigint not null default 0,     -- active question time only
  last_heartbeat_at timestamptz,
  started_at timestamptz default now(), finished_at timestamptz,
  score int,
  analysis_status text not null default 'pending'
    check (analysis_status in ('pending','running','done','failed'))
);
create index on attempts (user_id, status);
-- Exactly one in-progress attempt per user, enforced by the database as well as the API.
create unique index attempts_one_in_progress on attempts (user_id) where status = 'in_progress';

create table attempt_items (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references attempts on delete cascade,
  position int not null,
  question_id uuid not null references questions,
  state text not null default 'unseen' check (state in ('unseen','answered','skipped','not_reached')),
  selected_option text, numeric_answer numeric,
  is_correct boolean, marks int,
  time_spent_ms bigint not null default 0,
  revisited boolean not null default false,
  answered_at timestamptz,
  unique (attempt_id, position)
);
create index on attempt_items (question_id);

create table reasoning_entries (
  attempt_item_id uuid primary key references attempt_items on delete cascade,
  text text not null default '',
  updated_at timestamptz default now(),
  analysis jsonb,                    -- raw validated LLM output (section 5)
  verdict text check (verdict in ('right','partial','wrong','insufficient')),
  mistake_type text,
  confidence numeric, note text, analyzed_at timestamptz,
  admin_verdict text, admin_mistake_type text, reviewed_at timestamptz
);

create table mastery (
  user_id uuid references profiles, unit_id text references units,
  score numeric not null,            -- 0..100
  evidence_weight numeric not null,  -- cumulative weighted question count
  updated_at timestamptz default now(),
  primary key (user_id, unit_id)
);
create table mastery_history (
  user_id uuid, unit_id text, attempt_id uuid,
  test_score numeric not null, new_score numeric not null,
  created_at timestamptz default now(),
  primary key (user_id, unit_id, attempt_id)
);
create table reports (
  attempt_id uuid primary key references attempts,
  json jsonb not null, created_at timestamptz default now()
);

create table jobs (
  id bigserial primary key,
  type text not null check (type in ('analyze_attempt','assemble_set','generate_variants')),
  payload jsonb not null,
  status text not null default 'queued' check (status in ('queued','running','done','failed')),
  tries int not null default 0, max_tries int not null default 3,
  run_after timestamptz default now(), last_error text,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create index on jobs (status, run_after);

-- RLS on every table, no policies: anon and authenticated roles can read or write nothing.
alter table profiles enable row level security;
alter table clusters enable row level security;
alter table units enable row level security;
alter table questions enable row level security;
alter table question_stats enable row level security;
alter table question_flags enable row level security;
alter table test_sets enable row level security;
alter table test_set_items enable row level security;
alter table attempts enable row level security;
alter table attempt_items enable row level security;
alter table reasoning_entries enable row level security;
alter table mastery enable row level security;
alter table mastery_history enable row level security;
alter table reports enable row level security;
alter table jobs enable row level security;
