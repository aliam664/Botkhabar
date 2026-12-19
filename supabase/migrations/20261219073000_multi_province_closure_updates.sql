-- Support closure alerts from all provinces and thread substantive updates.
alter table public.bk_announcements
  add column if not exists reply_to_message_id bigint,
  add column if not exists event_key text,
  add column if not exists province text,
  add column if not exists event_date date,
  add column if not exists closure_mode text,
  add column if not exists scope text,
  add column if not exists affected_areas text[] not null default '{}',
  add column if not exists effective_time text,
  add column if not exists announcement_type text not null default 'new';

alter table public.bk_announcements
  drop constraint if exists bk_announcements_announcement_type_check;
alter table public.bk_announcements
  add constraint bk_announcements_announcement_type_check
  check (announcement_type in ('new', 'update'));

create index if not exists bk_announcements_event_idx
  on public.bk_announcements (event_key, sent_at desc)
  where status = 'sent';

insert into public.bk_settings (key, value)
values ('gemini_model', '"gemini-3.5-flash-lite"'::jsonb)
on conflict (key) do update
set value = excluded.value
where public.bk_settings.value #>> '{}' = 'gemini-2.5-flash';

insert into public.bk_settings (key, value)
values (
  'province_keywords',
  '["آذربایجان شرقی","آذربایجان غربی","اردبیل","اصفهان","البرز","ایلام","بوشهر","تهران","چهارمحال و بختیاری","خراسان جنوبی","خراسان رضوی","خراسان شمالی","خوزستان","زنجان","سمنان","سیستان و بلوچستان","فارس","قزوین","قم","کردستان","کرمان","کرمانشاه","کهگیلویه و بویراحمد","گلستان","گیلان","لرستان","مازندران","مرکزی","هرمزگان","همدان","یزد","کرج"]'::jsonb
)
on conflict (key) do update
set value = excluded.value;
