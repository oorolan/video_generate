-- VideoForge AI — Rich Studio Video Preferences (Visual, Narrative, Voice, Format, Subtitles, Audio)
alter table public.user_preferences
  add column if not exists studio_settings jsonb not null default '{}'::jsonb;
