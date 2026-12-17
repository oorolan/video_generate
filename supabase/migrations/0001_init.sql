-- VideoForge AI — Supabase Initial Schema, RLS, Storage & Job Queue
create extension if not exists pgcrypto;

-- 1. Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. User Preferences (saved defaults across projects)
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  default_template text not null default 'animated_story',
  default_language text not null default 'es',
  default_tone text not null default 'dinamico y directo',
  default_niche text not null default 'curiosidades y tecnologia',
  default_tts_provider text not null default 'edge_tts',
  default_voice_id text not null default 'es-MX-DaliaNeural',
  default_subtitle_style jsonb not null default '{
    "fontFamily": "Inter, system-ui, sans-serif",
    "fontSize": 64,
    "highlightColor": "#FACC15",
    "textColor": "#FFFFFF",
    "strokeColor": "#000000",
    "backgroundColor": "rgba(0,0,0,0.45)",
    "position": "center",
    "wordsPerLine": 3,
    "uppercase": true
  }'::jsonb,
  default_pixel_intensity int not null default 0,
  default_platforms text[] not null default array['youtube'],
  default_publish_mode text not null default 'review_first',
  dry_run_publish boolean not null default true,
  updated_at timestamptz not null default now()
);

-- 3. Project Batches (3-5 topic batches from natural language prompt)
create table if not exists public.project_batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  prompt text not null,
  enable_research boolean not null default true,
  requested_count int not null default 3,
  research_summary jsonb,
  status text not null default 'queued',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Projects (individual videos; series_id reserved for Phase 2 autonomous series)
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  batch_id uuid references public.project_batches(id) on delete set null,
  series_id uuid,
  title text not null,
  topic text not null,
  user_instruction text not null,
  template_id text not null default 'animated_story',
  status text not null default 'draft',
  current_stage text not null default 'research',
  publish_mode text not null default 'review_first',
  scheduled_for timestamptz,
  target_platforms text[] not null default array['youtube'],
  config jsonb not null default '{}'::jsonb,
  remotion_props jsonb,
  final_video_path text,
  final_video_url text,
  thumbnail_url text,
  duration_seconds numeric(8,2),
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Project Stages (granular stage outputs, user edits & regeneration versions)
create table if not exists public.project_stages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  stage_name text not null,
  version int not null default 1,
  status text not null default 'pending',
  agent_name text,
  output jsonb not null default '{}'::jsonb,
  user_edits jsonb,
  feedback_prompt text,
  error_message text,
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (project_id, stage_name)
);

-- 6. Assets Library (gameplays, pixel loops, B-roll, AI images, music)
create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  kind text not null,
  source text not null default 'upload',
  storage_path text,
  public_url text not null,
  mime_type text,
  duration_seconds numeric(8,2),
  tags text[] not null default '{}',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 7. Social Accounts (encrypted OAuth tokens)
create table if not exists public.social_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null,
  account_name text not null,
  external_account_id text not null,
  encrypted_access_token text not null,
  encrypted_refresh_token text,
  token_expires_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, platform, external_account_id)
);

-- 8. Publish Jobs (YouTube Shorts)
create table if not exists public.publish_jobs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  social_account_id uuid references public.social_accounts(id) on delete set null,
  platform text not null,
  status text not null default 'pending',
  dry_run boolean not null default true,
  title text,
  caption text not null default '',
  hashtags text[] not null default '{}',
  scheduled_for timestamptz,
  published_at timestamptz,
  external_post_id text,
  external_post_url text,
  response_payload jsonb,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 9. Worker Jobs Queue
create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  batch_id uuid references public.project_batches(id) on delete cascade,
  job_type text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued',
  progress int not null default 0,
  progress_message text,
  logs jsonb not null default '[]'::jsonb,
  attempts int not null default 0,
  max_attempts int not null default 3,
  run_after timestamptz not null default now(),
  locked_by text,
  locked_at timestamptz,
  completed_at timestamptz,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Indexes
create index if not exists idx_projects_user_created on public.projects (user_id, created_at desc);
create index if not exists idx_projects_batch on public.projects (batch_id);
create index if not exists idx_stages_project on public.project_stages (project_id);
create index if not exists idx_assets_user_kind on public.assets (user_id, kind);
create index if not exists idx_publish_jobs_project on public.publish_jobs (project_id);
create index if not exists idx_publish_jobs_schedule on public.publish_jobs (status, scheduled_for);
create index if not exists idx_jobs_claim on public.jobs (status, run_after, created_at) where status = 'queued';
create index if not exists idx_jobs_project on public.jobs (project_id, created_at desc);

-- Updated_at trigger helper
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated on public.profiles;
create trigger trg_profiles_updated before update on public.profiles for each row execute function public.set_updated_at();

drop trigger if exists trg_preferences_updated on public.user_preferences;
create trigger trg_preferences_updated before update on public.user_preferences for each row execute function public.set_updated_at();

drop trigger if exists trg_batches_updated on public.project_batches;
create trigger trg_batches_updated before update on public.project_batches for each row execute function public.set_updated_at();

drop trigger if exists trg_projects_updated on public.projects;
create trigger trg_projects_updated before update on public.projects for each row execute function public.set_updated_at();

drop trigger if exists trg_stages_updated on public.project_stages;
create trigger trg_stages_updated before update on public.project_stages for each row execute function public.set_updated_at();

drop trigger if exists trg_social_updated on public.social_accounts;
create trigger trg_social_updated before update on public.social_accounts for each row execute function public.set_updated_at();

drop trigger if exists trg_publish_updated on public.publish_jobs;
create trigger trg_publish_updated before update on public.publish_jobs for each row execute function public.set_updated_at();

drop trigger if exists trg_jobs_updated on public.jobs;
create trigger trg_jobs_updated before update on public.jobs for each row execute function public.set_updated_at();

-- Auto-create profile and preferences on user signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(coalesce(new.email, 'user'), '@', 1)))
  on conflict (id) do nothing;

  insert into public.user_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Atomic job claiming for independent workers
create or replace function public.claim_next_job(p_worker_id text)
returns setof public.jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.jobs;
begin
  select *
  into v_job
  from public.jobs
  where status = 'queued'
    and run_after <= now()
    and attempts < max_attempts
  order by created_at asc
  for update skip locked
  limit 1;

  if not found then
    return;
  end if;

  update public.jobs
  set
    status = 'running',
    locked_by = p_worker_id,
    locked_at = now(),
    attempts = attempts + 1,
    updated_at = now()
  where id = v_job.id
  returning * into v_job;

  return next v_job;
end;
$$;

revoke all on function public.claim_next_job(text) from public;
grant execute on function public.claim_next_job(text) to service_role;

-- Append progress log helper
create or replace function public.append_job_log(
  p_job_id uuid,
  p_progress int,
  p_message text,
  p_level text default 'info'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.jobs
  set
    progress = greatest(0, least(100, p_progress)),
    progress_message = p_message,
    logs = logs || jsonb_build_array(
      jsonb_build_object(
        'ts', now(),
        'level', p_level,
        'message', p_message
      )
    ),
    updated_at = now()
  where id = p_job_id;
end;
$$;

revoke all on function public.append_job_log(uuid, int, text, text) from public;
grant execute on function public.append_job_log(uuid, int, text, text) to service_role;

-- Enable Row Level Security (Multi-tenant isolation)
alter table public.profiles enable row level security;
alter table public.user_preferences enable row level security;
alter table public.project_batches enable row level security;
alter table public.projects enable row level security;
alter table public.project_stages enable row level security;
alter table public.assets enable row level security;
alter table public.social_accounts enable row level security;
alter table public.publish_jobs enable row level security;
alter table public.jobs enable row level security;

-- RLS Policies (idempotent)
drop policy if exists "Users view own profile" on public.profiles;
create policy "Users view own profile" on public.profiles for select using (auth.uid() = id);

drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile" on public.profiles for update using (auth.uid() = id);

drop policy if exists "Users manage own preferences" on public.user_preferences;
create policy "Users manage own preferences" on public.user_preferences for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users manage own batches" on public.project_batches;
create policy "Users manage own batches" on public.project_batches for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users manage own projects" on public.projects;
create policy "Users manage own projects" on public.projects for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users manage own stages" on public.project_stages;
create policy "Users manage own stages" on public.project_stages for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users manage own assets" on public.assets;
create policy "Users manage own assets" on public.assets for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users manage own social accounts" on public.social_accounts;
create policy "Users manage own social accounts" on public.social_accounts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users manage own publish jobs" on public.publish_jobs;
create policy "Users manage own publish jobs" on public.publish_jobs for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users manage own jobs" on public.jobs;
create policy "Users manage own jobs" on public.jobs for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Explicit schema & table grants (RLS enforces row isolation for authenticated)
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- Realtime publication (idempotent)
do $$
begin
  alter publication supabase_realtime add table public.projects;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.project_stages;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.jobs;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.publish_jobs;
exception when duplicate_object then null;
end $$;

-- Storage buckets (public read for media previews & external uploaders)
insert into storage.buckets (id, name, public)
values ('assets', 'assets', true)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('renders', 'renders', true)
on conflict (id) do nothing;

drop policy if exists "Public read assets" on storage.objects;
create policy "Public read assets" on storage.objects for select using (bucket_id in ('assets', 'renders'));

drop policy if exists "Authenticated users upload own assets" on storage.objects;
create policy "Authenticated users upload own assets" on storage.objects for insert to authenticated
  with check (bucket_id in ('assets', 'renders') and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Authenticated users delete own assets" on storage.objects;
create policy "Authenticated users delete own assets" on storage.objects for delete to authenticated
  using (bucket_id in ('assets', 'renders') and (storage.foldername(name))[1] = auth.uid()::text);
