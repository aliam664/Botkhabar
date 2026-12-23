-- ============================================================
-- Botkhabar — database schema
-- Run this once in the Supabase SQL editor (or `supabase db push`).
-- Tables are prefixed with bk_ so they never collide with other
-- projects sharing the same database.
-- ============================================================

-- Channels we monitor (public Telegram channels, username without @)
create table if not exists public.bk_channels (
  id              bigint generated always as identity primary key,
  username        text not null unique,
  title           text,
  is_active       boolean not null default true,
  last_message_id bigint not null default 0,   -- 0 = not baselined yet
  created_at      timestamptz not null default now()
);

-- Every message we have seen (dedup + audit trail)
create table if not exists public.bk_processed_messages (
  id                  bigint generated always as identity primary key,
  channel_id          bigint not null references public.bk_channels(id) on delete cascade,
  message_id          bigint not null,
  message_url         text,
  published_at        timestamptz,
  text                text,
  text_hash           text,                     -- sha256 of normalized text (cross-channel dedup)
  matched             boolean not null default false,
  matched_keywords    text[] not null default '{}',
  verification_status text not null default 'pending', -- pending|verified|rejected|duplicate|skipped
  verification_response jsonb,
  created_at          timestamptz not null default now(),
  unique (channel_id, message_id)
);

create index if not exists bk_processed_messages_hash_idx
  on public.bk_processed_messages (text_hash, created_at);

-- Hourly AI digests; only service-role Edge Functions can access these rows.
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

-- Announcements actually sent to the group
create table if not exists public.bk_announcements (
  id                   bigint generated always as identity primary key,
  processed_message_id bigint not null references public.bk_processed_messages(id) on delete cascade,
  group_chat_id        text not null,
  group_message_id     bigint,
  reply_to_message_id  bigint,
  event_key            text,
  province             text,
  event_date           date,
  closure_mode         text,
  scope                text,
  affected_areas       text[] not null default '{}',
  effective_time       text,
  effective_end_date   date,
  is_confirmed         boolean not null default true,
  announcement_type    text not null default 'new' check (announcement_type in ('new', 'update')),
  status               text not null default 'sent', -- sent|failed
  error                text,
  sent_at              timestamptz not null default now()
);
create index if not exists bk_announcements_event_idx
  on public.bk_announcements (event_key, sent_at desc)
  where status = 'sent';

-- Tunable settings (keywords, API, target group) — editable from the bot panel
create table if not exists public.bk_settings (
  key   text primary key,
  value jsonb not null
);

-- Admin-bot conversation state (one row per admin)
create table if not exists public.bk_bot_state (
  user_id    bigint primary key,
  step       text not null,
  data       jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

-- Structured audit trail for polling, verification, Telegram delivery, and admin actions.
-- Message text itself stays in bk_processed_messages; secrets are never copied here.
create table if not exists public.bk_event_logs (
  id                    bigint generated always as identity primary key,
  run_id                uuid,
  event_type            text not null,
  level                 text not null default 'info' check (level in ('debug', 'info', 'warn', 'error')),
  source                text not null,
  summary               text not null,
  channel_id            bigint references public.bk_channels(id) on delete set null,
  processed_message_id  bigint references public.bk_processed_messages(id) on delete set null,
  telegram_update_id    bigint,
  details               jsonb not null default '{}',
  created_at            timestamptz not null default now()
);
create index if not exists bk_event_logs_created_idx on public.bk_event_logs (created_at desc);
create index if not exists bk_event_logs_run_idx on public.bk_event_logs (run_id, created_at desc);
create index if not exists bk_event_logs_type_idx on public.bk_event_logs (event_type, created_at desc);

insert into public.bk_settings (key, value) values
  ('closure_keywords',  '["تعطیل","تعطیلی","تعطیل شد","تعطیل است","تعطیل می‌شود","تعطیل میشود"]'::jsonb),
  ('province_keywords', '["آذربایجان شرقی","آذربایجان غربی","اردبیل","اصفهان","البرز","ایلام","بوشهر","تهران","چهارمحال و بختیاری","خراسان جنوبی","خراسان رضوی","خراسان شمالی","خوزستان","زنجان","سمنان","سیستان و بلوچستان","فارس","قزوین","قم","کردستان","کرمان","کرمانشاه","کهگیلویه و بویراحمد","گلستان","گیلان","لرستان","مازندران","مرکزی","هرمزگان","همدان","یزد","کرج"]'::jsonb),
  ('school_keywords',   '["مدرسه","مدارس","آموزش و پرورش","آموزش‌وپرورش","امتحان","دانش‌آموز","دانش آموز"]'::jsonb),
  ('api_url',           '""'::jsonb), -- legacy; Gemini integration uses gemini_model and gemini_api_key
  ('api_key',           '""'::jsonb), -- legacy compatibility
  ('gemini_api_key',    '""'::jsonb),
  ('gemini_model',      '"gemini-3.5-flash-lite"'::jsonb),
  ('target_group_id',   '""'::jsonb)
on conflict (key) do nothing;

-- Lock the tables down: the Edge Functions talk with the service-role key
-- (which bypasses RLS), so no anon/authenticated policies are needed.
alter table public.bk_channels            enable row level security;
alter table public.bk_processed_messages  enable row level security;
alter table public.bk_digests              enable row level security;
alter table public.bk_announcements       enable row level security;
alter table public.bk_settings            enable row level security;
alter table public.bk_bot_state           enable row level security;
alter table public.bk_event_logs          enable row level security;
