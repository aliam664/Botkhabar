-- Botkhabar Gemini verifier defaults. Safe to run more than once.
insert into public.bk_settings (key, value) values
  ('gemini_api_key', '""'::jsonb),
  ('gemini_model', '"gemini-2.5-flash"'::jsonb)
on conflict (key) do nothing;
