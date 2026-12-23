alter table public.bk_processed_messages
  add column if not exists published_at timestamptz;

create table if not exists public.bk_digests (
  id bigint generated always as identity primary key,
  period_start timestamptz not null,
  period_end timestamptz not null,
  status text not null default 'processing'
    check (status in ('processing', 'ready', 'sent', 'no_news', 'error', 'delivery_error')),
  source_count integer not null default 0,
  source_message_ids bigint[] not null default '{}',
  summary_html text,
  api_calls integer not null default 0,
  prompt_tokens integer not null default 0,
  output_tokens integer not null default 0,
  telegram_message_id bigint,
  error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (period_start, period_end),
  check (period_end > period_start)
);

create index if not exists bk_digests_recent_idx
  on public.bk_digests (period_end desc);

alter table public.bk_digests enable row level security;
-- Service-role Edge Functions alone read/write digest rows; no client policies are added.
