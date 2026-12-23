-- Botkhabar scheduled check. CRON_SECRET must exist in Supabase Edge Function Secrets
-- and the matching value must be stored in Supabase Vault as botkhabar_cron_secret.
-- The Edge Function validates x-bk-cron-secret before doing any work.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Make this script safe to rerun: remove any prior job with this name.
select cron.unschedule(jobid)
from cron.job
where jobname = 'botkhabar-check-closures';

select cron.schedule(
  'botkhabar-check-closures',
  '* * * * *',
  $cron$
    select net.http_post(
      url := 'https://vnnjrnpgyvtuuqkaiyut.supabase.co/functions/v1/check-closures',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-bk-cron-secret', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'botkhabar_cron_secret'
          limit 1
        )
      ),
      body := '{}'::jsonb
    );
  $cron$
);

-- Run the digest at :35 UTC (:05 in Tehran), after the previous Tehran clock hour closes.
select cron.unschedule(jobid)
from cron.job
where jobname = 'botkhabar-hourly-news-digest';

select cron.schedule(
  'botkhabar-hourly-news-digest',
  '35 * * * *',
  $cron$
    select net.http_post(
      url := 'https://vnnjrnpgyvtuuqkaiyut.supabase.co/functions/v1/news-digest',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-bk-cron-secret', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'botkhabar_cron_secret'
          limit 1
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    );
  $cron$
);

-- Verify job and recent executions:
-- select jobid, jobname, schedule, active from cron.job where jobname = 'botkhabar-check-closures';
-- select jobid, status, return_message, start_time from cron.job_run_details order by start_time desc limit 10;
