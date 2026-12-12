create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  legacy_id text,
  name text not null,
  icon text default '📘',
  created_at timestamptz not null default now(),
  unique(user_id, legacy_id)
);

create table if not exists public.topics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  legacy_id text,
  name text not null,
  created_at timestamptz not null default now(),
  unique(user_id, legacy_id)
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  topic_id uuid references public.topics(id) on delete set null,
  legacy_id text,
  statement text not null,
  answer_key text,
  user_answer text,
  teacher_explanation text,
  student_explanation text,
  ai_analysis text,
  created_at timestamptz not null default now(),
  unique(user_id, legacy_id)
);

create table if not exists public.cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  topic_id uuid not null references public.topics(id) on delete cascade,
  legacy_id text,
  question text not null,
  answer text not null,
  explanation text default '',
  due_at timestamptz not null default now(),
  interval_days numeric not null default 0,
  reps integer not null default 0,
  lapses integer not null default 0,
  streak integer not null default 0,
  fsrs_state jsonb not null default '{}'::jsonb,
  history jsonb not null default '[]'::jsonb,
  source_question_id uuid references public.questions(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, legacy_id)
);

create table if not exists public.review_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  card_id uuid not null references public.cards(id) on delete cascade,
  rating text not null check (rating in ('again','hard','good','easy')),
  reviewed_at timestamptz not null default now()
);

create index if not exists subjects_user_idx on public.subjects(user_id);
create index if not exists topics_user_idx on public.topics(user_id);
create index if not exists cards_user_due_idx on public.cards(user_id, due_at);
create index if not exists questions_user_created_idx on public.questions(user_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.subjects enable row level security;
alter table public.topics enable row level security;
alter table public.questions enable row level security;
alter table public.cards enable row level security;
alter table public.review_logs enable row level security;

create policy "profile own row" on public.profiles for all using (auth.uid() = id) with check (auth.uid() = id);
create policy "subjects own rows" on public.subjects for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "topics own rows" on public.topics for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "questions own rows" on public.questions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "cards own rows" on public.cards for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "review logs own rows" on public.review_logs for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id) values (new.id) on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();
