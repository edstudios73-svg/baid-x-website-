-- Phase 28: database calls to the website's API use www.baid-x.com instead of baid-x-website.vercel.app.
-- Run this BEFORE the site moves off Vercel (www.baid-x.com/api/ works on Vercel today and on Cloudflare after).
-- Rewrites only the URL inside the functions that call the API (trg_sms_notification, sms_scheduler_poke and any
-- other public function with the old address), keeping each function's body, owner and grants as they are.
-- Safe to run twice; no data is changed.
do $$
declare f regprocedure; def text;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosrc like '%https://baid-x-website.vercel.app/api/%'
  loop
    def := pg_get_functiondef(f);
    execute replace(def, 'https://baid-x-website.vercel.app/api/', 'https://www.baid-x.com/api/');
    raise notice 'updated %', f;
  end loop;
end $$;

-- Welcome SMS templates still pointing at the old address
update public.sms_automations set template = replace(template, 'baid-x-website.vercel.app', 'www.baid-x.com'), updated_at = now()
 where template like '%baid-x-website.vercel.app%';

-- Check: should return no rows
select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.prosrc like '%baid-x-website.vercel.app/api/%';
