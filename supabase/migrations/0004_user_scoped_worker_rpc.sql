-- VideoForge AI — User-Scoped Worker RPCs & Storage Update Policy
-- Allows the Desktop app's embedded worker to run strictly under the logged-in
-- user's Supabase JWT + RLS without bundling SUPABASE_SERVICE_ROLE_KEY.

create or replace function public.claim_my_next_job(p_worker_id text)
returns setof public.jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_job public.jobs;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select *
  into v_job
  from public.jobs
  where user_id = v_uid
    and status = 'queued'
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
    and user_id = v_uid
  returning * into v_job;

  return next v_job;
end;
$$;

revoke all on function public.claim_my_next_job(text) from public;
grant execute on function public.claim_my_next_job(text) to authenticated;

create or replace function public.append_my_job_log(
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
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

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
  where id = p_job_id
    and user_id = v_uid;
end;
$$;

revoke all on function public.append_my_job_log(uuid, int, text, text) from public;
grant execute on function public.append_my_job_log(uuid, int, text, text) to authenticated;

create or replace function public.requeue_my_stale_jobs(p_stale_minutes int default 15)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_count int := 0;
begin
  if v_uid is null then
    return 0;
  end if;

  with updated as (
    update public.jobs
    set
      status = 'queued',
      locked_by = null,
      locked_at = null,
      error_message = 'Recuperado por timeout de worker previo'
    where user_id = v_uid
      and status = 'running'
      and locked_at < (now() - make_interval(mins => greatest(1, p_stale_minutes)))
    returning id
  )
  select count(*) into v_count from updated;

  return coalesce(v_count, 0);
end;
$$;

revoke all on function public.requeue_my_stale_jobs(int) from public;
grant execute on function public.requeue_my_stale_jobs(int) to authenticated;

drop policy if exists "Authenticated users update own assets" on storage.objects;
create policy "Authenticated users update own assets"
  on storage.objects for update to authenticated
  using (bucket_id in ('assets', 'renders') and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id in ('assets', 'renders') and (storage.foldername(name))[1] = auth.uid()::text);
