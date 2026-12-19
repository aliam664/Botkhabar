-- Botkhabar — schedule the deployed check-closures Edge Function.
-- The project job was created in TikTacProject (job id 5) and runs each minute.
-- check-closures currently has verify_jwt=false, so pg_net calls it without a JWT.
-- Before enabling the bot token, protect this endpoint with a shared cron secret
-- (checked by the function and supplied from Supabase Vault in this job).

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'botkhabar-check-closures',
  '* * * * *',
  $cron$
    select net.http_post(
      url := 'https://vnnjrnpgyvtuuqkaiyut.supabase.co/functions/v1/check-closures',
      headers := '{"Content-Type":"application/json"}'::jsonb,
      body := '{}'::jsonb
    );
  $cron$
);

-- Verify scheduled job:
-- select jobid, jobname, schedule, active from cron.job where jobname = 'botkhabar-check-closures';
-- Inspect recent runs:
-- select jobid, status, return_message, start_time from cron.job_run_details where jobid = 5 order by start_time desc limit 5;
