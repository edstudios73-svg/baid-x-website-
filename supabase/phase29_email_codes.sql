-- BAID X · Phase 29: sign-in codes by email, and sign in with a code (phone or email).
-- Additive only. Email codes are made by the server, sent through Zend email and stored only as an HMAC (never the code).
-- Service-role only (RLS on, no policies), like the phone code table.

-- 1) Email codes
create table if not exists public.email_otp_requests (
  id uuid primary key default gen_random_uuid(),
  email text not null,                        -- lower-cased
  purpose text not null check (purpose in ('signup','login','reset')),
  code_hash text not null,                    -- HMAC-SHA256 of the code, never the code
  status text not null default 'sent' check (status in ('sent','verified','expired','failed')),
  attempts integer not null default 0,
  user_id uuid references auth.users(id) on delete set null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  password_set_at timestamptz
);
create index if not exists email_otp_email_idx on public.email_otp_requests (email, created_at desc);
create index if not exists email_otp_user_idx on public.email_otp_requests (user_id, verified_at desc);
alter table public.email_otp_requests enable row level security;
revoke all on public.email_otp_requests from anon, authenticated;

-- 2) Phone codes may now also be used to sign in
alter table public.sasusync_otp_requests drop constraint if exists sasusync_otp_requests_purpose_check;
alter table public.sasusync_otp_requests add constraint sasusync_otp_requests_purpose_check check (purpose in ('signup','reset','login'));

-- 3) Account by email (server only)
create or replace function public.auth_user_by_email(p_email text) returns uuid language sql stable security definer set search_path = public, auth as $$
  select id from auth.users where lower(email) = lower(trim(p_email)) limit 1 $$;
revoke execute on function public.auth_user_by_email(text) from public, anon, authenticated;
