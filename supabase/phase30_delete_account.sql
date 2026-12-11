-- Phase 30: members delete their own account (Play Store and App Store require it).
--
-- public.delete_my_account() runs for the signed-in member only. It refuses while money is still theirs or
-- in flight (wallet balance, locked or disputed escrow, open orders, pending withdrawals) and for staff logins.
-- Otherwise it removes the member's jobs, projects they own, organizations they own, uploaded files and the
-- auth user (profiles, chats, notifications and the rest cascade). Money records (wallet transactions,
-- escrow, billing payments, the platform ledger) are kept for accounting. Rows elsewhere that point at the
-- member are set to null where the column allows it and deleted where it doesn't.

create or replace function public.delete_my_account()
returns jsonb
language plpgsql
security definer
set search_path = public, auth, storage, pg_temp
as $$
declare
  uid uuid := auth.uid();
  r record;
  pending int;
  pass int;
  n_files int := 0;
  role_ text;
begin
  if uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if exists (select 1 from admin_users where id = uid) then
    raise exception 'Staff accounts are removed by a Super Admin in Mission Control.' using errcode = '42501';
  end if;

  if exists (select 1 from wallet_accounts where owner_id = uid and (coalesce(available_ghs, 0) > 0 or coalesce(pending_ghs, 0) > 0)) then
    raise exception 'Your wallet still has money in it. Withdraw it first, then delete your account.' using errcode = 'P0001';
  end if;
  if exists (select 1 from escrow_holds where (payer_id = uid or receiver_id = uid) and status in ('locked', 'disputed')) then
    raise exception 'You have payments held for work that is not finished. Finish or cancel that work first.' using errcode = 'P0001';
  end if;
  if exists (select 1 from orders where (buyer_id = uid or business_id = uid) and status in ('placed', 'accepted', 'delivered', 'disputed')) then
    raise exception 'You have open orders. Complete or cancel them first.' using errcode = 'P0001';
  end if;
  if exists (select 1 from withdrawal_requests where owner_id = uid and status in ('pending', 'processing')) then
    raise exception 'A withdrawal is still being processed. Try again once it is done.' using errcode = 'P0001';
  end if;

  select role into role_ from account_roles where user_id = uid;

  create temp table _bx_proj on commit drop as select id from projects where company_id = uid or created_by = uid;
  create temp table _bx_job on commit drop as select id from jobs where employer_id = uid or company_id = uid or project_id in (select id from _bx_proj);
  create temp table _bx_org on commit drop as select id from organizations where owner_id = uid;

  -- Children first. Several passes so rows that depend on each other go in the right order.
  for pass in 1..4 loop
    for r in
      select c.conrelid::regclass::text as tbl, a.attname as col, c.confrelid::regclass::text as ref, a.attnotnull as notnull
      from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
      where c.contype = 'f' and c.confdeltype in ('a', 'r', 'n')
        and c.confrelid::regclass::text in ('projects', 'jobs', 'organizations')
        and c.conrelid::regclass::text not in ('projects', 'jobs', 'organizations')
    loop
      begin
        execute format('delete from %s where %I in (select id from %s)', r.tbl, r.col,
          case r.ref when 'projects' then '_bx_proj' when 'jobs' then '_bx_job' else '_bx_org' end);
      exception when foreign_key_violation then null; -- a later pass clears what blocks it
      end;
    end loop;
  end loop;
  update jobs set project_id = null where project_id in (select id from _bx_proj) and id not in (select id from _bx_job);
  delete from jobs where id in (select id from _bx_job);
  delete from projects where id in (select id from _bx_proj);
  update projects set org_id = null where org_id in (select id from _bx_org);
  delete from organizations where id in (select id from _bx_org);

  -- Rows elsewhere that point at the member: null where allowed, otherwise removed.
  for pass in 1..4 loop
    for r in
      select c.conrelid::regclass::text as tbl, a.attname as col, a.attnotnull as notnull
      from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
      where c.contype = 'f' and c.confdeltype in ('a', 'r')
        and c.confrelid::regclass::text in ('auth.users', 'users', 'worker_profiles', 'company_profiles', 'project_manager_profiles', 'business_profiles', 'individual_employer_profiles')
        and c.conrelid::regclass::text not like 'auth.%'
    loop
      begin
        if r.notnull then execute format('delete from %s where %I = $1', r.tbl, r.col) using uid;
        else execute format('update %s set %I = null where %I = $1', r.tbl, r.col, r.col) using uid;
        end if;
      exception when foreign_key_violation then null;
      end;
    end loop;
  end loop;

  -- Personal rows kept without a foreign key.
  delete from user_keys where user_id = uid;
  delete from key_backups where user_id = uid;
  delete from user_presence where user_id = uid;
  delete from boosts where user_id = uid or target_id = uid;
  delete from business_products where business_id = uid;
  delete from company_join_codes where company_id = uid;
  delete from verification_reviews where profile_id = uid;
  delete from job_applications where worker_id = uid;
  delete from org_members where user_id = uid;
  delete from payout_methods where worker_id = uid;

  -- Uploaded files (photos, Ghana Card, documents) live under the member's own folder.
  perform set_config('storage.allow_delete_query', 'true', true);
  with gone as (
    delete from storage.objects where owner = uid or (storage.foldername(name))[1] = uid::text returning 1
  ) select count(*) into n_files from gone;

  insert into audit_logs (actor_id, action, entity_type, entity_id, meta)
  values (null, 'account.self_deleted', 'account', uid::text, jsonb_build_object('role', role_, 'files', n_files));

  delete from auth.users where id = uid;
  delete from conversations cv where not exists (select 1 from conversation_participants p where p.conversation_id = cv.id);

  return jsonb_build_object('deleted', true);
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
