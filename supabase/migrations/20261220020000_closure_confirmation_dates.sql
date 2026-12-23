-- Persist confirmation state and the full effective period for closure announcements.
alter table public.bk_announcements
  add column if not exists effective_end_date date,
  add column if not exists is_confirmed boolean;

-- Existing sent announcements came from the strict verified-only workflow.
update public.bk_announcements
set is_confirmed = true
where is_confirmed is null;

alter table public.bk_announcements
  alter column is_confirmed set default true,
  alter column is_confirmed set not null;
