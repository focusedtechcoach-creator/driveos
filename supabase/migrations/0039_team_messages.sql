-- 0039: Team messages — one internal chat for every staff member (teachers, office, admin, developer).
--  * team_messages: the chat. Staff read and post; nobody edits or deletes.
--  * team_reads: when each person last opened Team Message (pressing the button marks everything read).
--  * push_subscriptions: devices that turned on notifications (Web Push). Each person sees only their own.
--  * push_keys: the server's Web Push (VAPID) key pair. Created by the send-push function itself; no policies,
--    so only the service role can read it. The public half is copied to settings.vapid_public_key.
--  * A new message calls the send-push edge function, which notifies every other staff device.
create table if not exists team_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references profiles(id) default auth.uid(),
  body text not null check (length(trim(body)) > 0 and length(body) <= 4000),
  created_at timestamptz not null default now(),
  pushed_at timestamptz);
create index if not exists team_messages_created on team_messages(created_at desc);
alter table team_messages enable row level security;
drop policy if exists tm_sel on team_messages; create policy tm_sel on team_messages for select using (is_staff());
drop policy if exists tm_ins on team_messages; create policy tm_ins on team_messages for insert with check (is_staff() and sender_id = auth.uid());

create table if not exists team_reads (profile_id uuid primary key references profiles(id) on delete cascade, last_read_at timestamptz not null default now());
alter table team_reads enable row level security;
drop policy if exists tr_own on team_reads; create policy tr_own on team_reads for all using (profile_id = auth.uid()) with check (profile_id = auth.uid());

create or replace function team_unread() returns int language sql stable security definer set search_path = public as $$
  select case when not is_staff() then 0 else (select count(*)::int from team_messages m
    where m.sender_id <> auth.uid() and m.created_at > coalesce((select last_read_at from team_reads where profile_id = auth.uid()), '-infinity'::timestamptz)) end $$;
create or replace function team_mark_read() returns void language sql security definer set search_path = public as $$
  insert into team_reads(profile_id, last_read_at) select auth.uid(), now() where is_staff()
  on conflict (profile_id) do update set last_read_at = now() $$;
revoke all on function team_unread(), team_mark_read() from public, anon;
grant execute on function team_unread(), team_mark_read() to authenticated;

create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles(id) on delete cascade default auth.uid(),
  endpoint text not null unique, p256dh text not null, auth text not null, user_agent text,
  created_at timestamptz not null default now());
alter table push_subscriptions enable row level security;
drop policy if exists ps_own on push_subscriptions; create policy ps_own on push_subscriptions for all using (profile_id = auth.uid()) with check (profile_id = auth.uid());

create table if not exists push_keys (id int primary key default 1 check (id = 1), public_key text not null, private_jwk jsonb not null, created_at timestamptz not null default now());
alter table push_keys enable row level security;   -- no policies: service role only

create or replace function team_push_kick() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if setting_text('project_url') is not null then
    perform net.http_post(url := setting_text('project_url') || '/functions/v1/send-push', headers := '{"Content-Type":"application/json"}'::jsonb,
      body := jsonb_build_object('message_id', new.id));
  end if;
  return null;
end $$;
drop trigger if exists trg_team_push on team_messages;
create trigger trg_team_push after insert on team_messages for each row execute function team_push_kick();
