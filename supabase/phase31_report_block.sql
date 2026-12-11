-- Phase 31: members can report and block other members (Google Play and App Store rules for apps where
-- people chat and publish profiles).
--
-- * report_member(target, category, notes, message?) files a row in public.reports, which Mission Control
--   already lists (Support → Reports). Staff are told through a notification. A member can file at most
--   20 reports a day.
-- * block_user / unblock_user / my_blocks manage public.user_blocks. A block works both ways for messages:
--   neither person can send in their direct chat (enforced by a trigger on messages). The website and the
--   app also hide blocked people from Discover and the chat list.

create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked_idx on public.user_blocks (blocked_id);
alter table public.user_blocks enable row level security;
drop policy if exists user_blocks_own_read on public.user_blocks;
create policy user_blocks_own_read on public.user_blocks for select to authenticated using (blocker_id = auth.uid());
revoke insert, update, delete on public.user_blocks from anon, authenticated;
grant select on public.user_blocks to authenticated;

create or replace function public.is_blocked_between(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from user_blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;
revoke all on function public.is_blocked_between(uuid, uuid) from public, anon;
grant execute on function public.is_blocked_between(uuid, uuid) to authenticated;

create or replace function public.block_user(p_user uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_user is null or p_user = me then raise exception 'Choose someone else to block.' using errcode = 'P0001'; end if;
  if public._is_staff(p_user) then raise exception 'BAID X support can''t be blocked.' using errcode = 'P0001'; end if;
  insert into user_blocks (blocker_id, blocked_id) values (me, p_user) on conflict do nothing;
  return jsonb_build_object('blocked', true);
end $$;

create or replace function public.unblock_user(p_user uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  delete from user_blocks where blocker_id = auth.uid() and blocked_id = p_user;
  return jsonb_build_object('blocked', false);
end $$;

create or replace function public.my_blocks()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.blocked_id, 'name', public._chat_name(b.blocked_id), 'photo', public._chat_photo(b.blocked_id), 'at', b.created_at) order by b.created_at desc), '[]')
  from user_blocks b where b.blocker_id = auth.uid();
$$;

create or replace function public.report_member(p_target uuid, p_category text, p_notes text default '', p_message uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); cat text := lower(coalesce(p_category, 'other')); rid uuid; trole text; who text;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_target is null or p_target = me then raise exception 'Choose someone else to report.' using errcode = 'P0001'; end if;
  if cat not in ('scam', 'harassment', 'fake_profile', 'inappropriate', 'spam', 'other') then cat := 'other'; end if;
  if (select count(*) from reports where reporter_id = me and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You have sent a lot of reports today. Try again tomorrow.' using errcode = 'P0001';
  end if;
  select role into trole from account_roles where user_id = p_target;
  who := coalesce(public._person_name(p_target), 'a member');
  insert into reports (reporter_id, target_type, target_id, target_role, category, title, notes)
  values (me, case when p_message is null then 'user' else 'message' end, coalesce(p_message, p_target)::text, trole, cat,
          initcap(replace(cat, '_', ' ')) || ': ' || who, left(trim(coalesce(p_notes, '')), 1000)
            || case when p_message is not null then E'\nMember: ' || p_target::text else '' end)
  returning id into rid;
  perform public.notify_user(a.id, 'report', 'New report', 'A member reported ' || who || '. Open Mission Control → Reports.', '/admin.html', jsonb_build_object('report_id', rid))
  from admin_users a;
  return jsonb_build_object('id', rid);
end $$;

revoke all on function public.block_user(uuid) from public, anon;
revoke all on function public.unblock_user(uuid) from public, anon;
revoke all on function public.my_blocks() from public, anon;
revoke all on function public.report_member(uuid, text, text, uuid) from public, anon;
grant execute on function public.block_user(uuid) to authenticated;
grant execute on function public.unblock_user(uuid) to authenticated;
grant execute on function public.my_blocks() to authenticated;
grant execute on function public.report_member(uuid, text, text, uuid) to authenticated;

-- Nobody can send into a direct chat where either person blocked the other.
create or replace function public.trg_message_block_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare other uuid;
begin
  select case when p.user_a = new.sender_id then p.user_b else p.user_a end into other
  from direct_conversation_pairs p where p.conversation_id = new.conversation_id;
  if other is not null and public.is_blocked_between(new.sender_id, other) then
    raise exception 'You can''t message this person.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists messages_block_guard on public.messages;
create trigger messages_block_guard before insert on public.messages for each row execute function public.trg_message_block_guard();

-- Mission Control: show who a report is about.
create or replace function public.admin_reports()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform _need('support', 'VIEW');
  return (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'category', r.category, 'status', r.status, 'target_type', r.target_type,
            'target_id', r.target_id, 'target', case when r.target_type = 'user' and r.target_id ~ '^[0-9a-f-]{36}$' then public._person_name(r.target_id::uuid) end,
            'notes', r.notes, 'resolution', r.resolution_notes, 'created_at', r.created_at, 'reporter', coalesce(public._person_name(r.reporter_id), '—')) order by r.created_at desc), '[]')
          from (select * from reports order by created_at desc limit 200) r);
end $$;
