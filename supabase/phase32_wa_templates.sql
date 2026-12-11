-- Phase 32: WhatsApp template library (api/_lib/messaging/wa-library.js).
-- wa_templates: each library template's Zend id and WhatsApp approval status (written by /api/messaging-admin wa_sync).
-- wa_automations: the rules that message members by themselves (all OFF until staff turn them on), plus a master switch
-- platform_settings.wa_automations_enabled (OFF). wa_member_context() gives the server one member's facts to fill a template;
-- wa_auto_candidates() picks who a rule fits now. Sends are logged in notification_logs (meta.wa_template), which the
-- cooldowns read. Service role only: none of these are reachable by members; staff read through the API route.
-- Additive only: no table, column or row is dropped.

create table if not exists public.wa_templates (
  key text primary key,
  zend_name text,
  zend_id text,
  wa_status text not null default 'not_submitted' check (wa_status in ('not_submitted', 'pending', 'approved', 'rejected')),
  checked_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.wa_templates enable row level security; -- no policies: service role only

create table if not exists public.wa_automations (
  key text primary key,
  enabled boolean not null default false,
  delay_days int not null default 2 check (delay_days between 0 and 90),
  cooldown_days int not null default 7 check (cooldown_days between 1 and 365),
  max_sends int not null default 3 check (max_sends between 1 and 20),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.wa_automations enable row level security; -- no policies: service role only

insert into public.wa_automations (key, delay_days, cooldown_days, max_sends) values
  ('verify_finish', 2, 5, 3), ('verify_resubmit', 1, 4, 3), ('profile_photo', 3, 14, 2), ('plan_renewal', 3, 20, 12),
  ('plan_grace', 0, 2, 3), ('job_post_first', 5, 30, 2), ('comeback', 30, 45, 3)
on conflict (key) do nothing;

insert into public.platform_settings (key, value) values ('wa_automations_enabled', 'false'::jsonb) on conflict (key) do nothing;

-- the hourly automation run is a messaging job like the others
alter table public.sms_jobs drop constraint if exists sms_jobs_kind_check;
alter table public.sms_jobs add constraint sms_jobs_kind_check check (kind in ('broadcast', 'welcome', 'wa_auto'));

create index if not exists notification_logs_wa_template_idx on public.notification_logs ((meta->>'wa_template'), user_id, created_at desc) where meta ? 'wa_template';

-- one member's profile row as json, whatever their role
create or replace function public._wa_profile(p_user uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select case a.role
    when 'worker' then (select to_jsonb(x) from worker_profiles x where x.id = p_user)
    when 'company' then (select to_jsonb(x) from company_profiles x where x.id = p_user)
    when 'project-manager' then (select to_jsonb(x) from project_manager_profiles x where x.id = p_user)
    when 'business' then (select to_jsonb(x) from business_profiles x where x.id = p_user)
    when 'individual-employer' then (select to_jsonb(x) from individual_employer_profiles x where x.id = p_user) end
  from account_roles a where a.user_id = p_user order by a.created_at limit 1 $$;

-- what verification still needs (same checks as Mission Control's Readiness list)
create or replace function public._wa_missing_docs(p jsonb, p_role text) returns text[] language sql immutable as $$
  select array_remove(array[
    case when coalesce(nullif(p->>'ghana_card_number', ''), nullif(p->'profile_sections'->>'ghana_card_number', '')) is null then 'your Ghana Card number' end,
    case when coalesce(nullif(p->>'ghana_card_front_url', ''), nullif(p->'profile_sections'->>'ghana_card_front', ''), nullif(p->>'contact_ghana_card_url', '')) is null then 'a photo of the front of your Ghana Card' end,
    case when coalesce(nullif(p->>'ghana_card_back_url', ''), nullif(p->'profile_sections'->>'ghana_card_back', ''), nullif(p->>'contact_ghana_card_url', '')) is null then 'a photo of the back of your Ghana Card' end,
    case when p_role in ('company', 'business') and coalesce(nullif(p->>'business_registration_doc_url', ''), nullif(p->>'rgd_registration_number', '')) is null then 'your business registration' end
  ], null) $$;

create or replace function public._wa_missing_profile(p jsonb) returns text[] language sql immutable as $$
  select array_remove(array[
    case when coalesce(nullif(p->>'profile_photo_url', ''), nullif(p->>'company_logo_url', ''), nullif(p->>'logo_url', '')) is null then 'a profile photo or logo' end,
    case when coalesce(nullif(p->>'region', ''), nullif(p->>'city_town', '')) is null then 'your location' end
  ], null) $$;

-- a send counts once it was accepted, or when Zend did not answer (it may have gone out: never risk a second one)
create or replace function public._wa_counted(st text, err text) returns boolean language sql immutable as $$
  select st in ('queued', 'sent') or (st = 'failed' and err in ('TIMEOUT', 'NETWORK')) $$;

create or replace function public.wa_member_context(p_user uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare a account_roles; p jsonb; sub jsonb; u record;
begin
  select * into a from account_roles where user_id = p_user order by created_at limit 1;
  if not found then return null; end if;
  p := coalesce(_wa_profile(p_user), '{}'::jsonb);
  select jsonb_build_object('tier', mp.tier, 'status', s.status, 'period_end', s.current_period_end, 'grace_until', s.grace_until, 'cancel', coalesce(s.cancel_at_period_end, false))
    into sub from subscriptions s join membership_plans mp on mp.id = s.membership_plan_id where s.user_id = p_user order by s.updated_at desc nulls last limit 1;
  select created_at, last_sign_in_at into u from auth.users where id = p_user;
  return jsonb_build_object(
    'user_id', p_user, 'role', a.role, 'account_status', a.account_status,
    'name', coalesce(p->>'full_name', p->>'company_name', p->>'business_name'),
    'phone', coalesce((select phone from phone_identities where user_id = p_user limit 1), p->>'phone_number', p->>'contact_phone'),
    'opted_out', coalesce((select not np.sms_enabled from notification_preferences np where np.user_id = p_user), false),
    'verification', p->>'verification_status', 'rejection_reason', p->>'rejection_reason',
    'missing_docs', to_jsonb(_wa_missing_docs(p, a.role)), 'missing_profile', to_jsonb(_wa_missing_profile(p)),
    'plan', sub, 'created_at', coalesce(u.created_at, a.created_at), 'last_sign_in_at', u.last_sign_in_at,
    'jobs_posted', (select count(*) from jobs j where j.company_id = p_user or j.employer_id = p_user),
    'sends', coalesce((select jsonb_object_agg(k, jsonb_build_object('n', n, 'last', last)) from (
      select meta->>'wa_template' k, count(*) n, max(created_at) last from notification_logs
      where user_id = p_user and meta ? 'wa_template' and _wa_counted(status, error) group by 1) z), '{}'::jsonb));
end $$;

-- members a rule fits right now (rules mirror the suggest() checks in wa-library.js)
create or replace function public.wa_auto_candidates(p_key text, p_limit int default 50) returns setof uuid language plpgsql stable security definer set search_path = public as $$
declare r wa_automations; d interval;
begin
  select * into r from wa_automations where key = p_key and enabled;
  if not found then return; end if;
  d := make_interval(days => r.delay_days);
  return query
  with m as (select a.user_id, a.role, a.created_at, coalesce(_wa_profile(a.user_id), '{}'::jsonb) p from account_roles a where a.account_status = 'active'),
  sent as (select user_id, count(*) n, max(created_at) last from notification_logs where meta->>'wa_template' = p_key and _wa_counted(status, error) group by user_id)
  select m.user_id from m
    left join sent on sent.user_id = m.user_id
    left join auth.users u on u.id = m.user_id
    left join notification_preferences np on np.user_id = m.user_id
  where coalesce(sent.n, 0) < r.max_sends
    and (sent.last is null or sent.last < now() - make_interval(days => r.cooldown_days))
    and coalesce(np.sms_enabled, true)
    and case p_key
      when 'verify_finish' then m.p->>'verification_status' = 'pending_verification' and cardinality(_wa_missing_docs(m.p, m.role)) > 0 and m.created_at < now() - d
      when 'verify_resubmit' then m.p->>'verification_status' = 'resubmit_required' and coalesce((m.p->>'updated_at')::timestamptz, m.created_at) < now() - d
      when 'profile_photo' then 'a profile photo or logo' = any(_wa_missing_profile(m.p)) and m.created_at < now() - d
      when 'plan_grace' then exists (select 1 from subscriptions s where s.user_id = m.user_id and s.status = 'grace_period')
      when 'plan_renewal' then exists (select 1 from subscriptions s where s.user_id = m.user_id and s.status = 'active' and not coalesce(s.cancel_at_period_end, false)
        and s.current_period_end between now() and now() + make_interval(days => greatest(r.delay_days, 1)))
      when 'job_post_first' then m.role in ('company', 'business', 'individual-employer', 'project-manager') and m.created_at < now() - d
        and not exists (select 1 from jobs j where j.company_id = m.user_id or j.employer_id = m.user_id)
      when 'comeback' then coalesce(u.last_sign_in_at, m.created_at) < now() - make_interval(days => greatest(r.delay_days, 7))
      else false end
  order by m.created_at limit least(greatest(p_limit, 1), 200);
end $$;

-- queues one automation run an hour, 09:00 to 17:59 Ghana time, only while the master switch and a rule are on
create or replace function public.wa_auto_enqueue() returns void language plpgsql security definer set search_path = public as $$
begin
  if extract(hour from now() at time zone 'Africa/Accra') not between 9 and 17 then return; end if;
  if coalesce((select value from platform_settings where key = 'wa_automations_enabled'), 'false'::jsonb) <> 'true'::jsonb then return; end if;
  if not exists (select 1 from wa_automations where enabled) then return; end if;
  insert into sms_jobs (kind, run_at, payload, dedupe_key) values ('wa_auto', now(), '{}'::jsonb, 'wa_auto:' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24'))
  on conflict (dedupe_key) do nothing;
end $$;

revoke all on function public._wa_profile(uuid), public._wa_missing_docs(jsonb, text), public._wa_missing_profile(jsonb), public._wa_counted(text, text),
  public.wa_member_context(uuid), public.wa_auto_candidates(text, int), public.wa_auto_enqueue() from public, anon, authenticated;
grant execute on function public.wa_member_context(uuid), public.wa_auto_candidates(text, int) to service_role;

select cron.schedule('wa-auto', '23 * * * *', 'select public.wa_auto_enqueue()');
