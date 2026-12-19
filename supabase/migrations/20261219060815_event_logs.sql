-- Structured Botkhabar audit log; safe to rerun.
create table if not exists public.bk_event_logs (
  id bigint generated always as identity primary key,
  run_id uuid,
  event_type text not null,
  level text not null default 'info' check (level in ('debug', 'info', 'warn', 'error')),
  source text not null,
  summary text not null,
  channel_id bigint references public.bk_channels(id) on delete set null,
  processed_message_id bigint references public.bk_processed_messages(id) on delete set null,
  telegram_update_id bigint,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists bk_event_logs_created_idx on public.bk_event_logs (created_at desc);
create index if not exists bk_event_logs_run_idx on public.bk_event_logs (run_id, created_at desc);
create index if not exists bk_event_logs_type_idx on public.bk_event_logs (event_type, created_at desc);
alter table public.bk_event_logs enable row level security;
