-- VideoForge AI — Per-User Encrypted API Keys & Provider IDs
create table if not exists public.user_api_keys (
  user_id uuid primary key references auth.users(id) on delete cascade,
  encrypted_gemini_api_key text,
  gemini_model text,
  gemini_image_model text,
  encrypted_openai_api_key text,
  encrypted_elevenlabs_api_key text,
  encrypted_pexels_api_key text,
  encrypted_pixabay_api_key text,
  google_client_id text,
  encrypted_google_client_secret text,
  google_redirect_uri text,
  youtube_channel_handle text,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_user_api_keys_updated on public.user_api_keys;
create trigger trg_user_api_keys_updated
  before update on public.user_api_keys
  for each row execute function public.set_updated_at();

alter table public.user_api_keys enable row level security;

drop policy if exists "Users manage own api keys" on public.user_api_keys;
create policy "Users manage own api keys"
  on public.user_api_keys
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update, delete on table public.user_api_keys to authenticated, service_role;
