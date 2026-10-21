-- 0025 — Weekly owner check-ins ("Is your tour this week right?")
--
-- Every Monday each claimed truck's owner gets an e-mail with this week's tour
-- and a link to /confirm. On Wednesday only owners who neither confirmed nor
-- edited their schedule get one reminder. Max two e-mails per truck per week.
--
-- Pieces:
--   1. trucks.schedule_confirmed_at / schedule_changed_at
--   2. truck_owners.reminders_off  (one-click opt-out)
--   3. owner_checkins              (one row per truck + owner + kind + week)
--   4. trigger: any schedule edit stamps trucks.schedule_changed_at
--   5. checkin_prepare / checkin_mark_sent  — secret-gated, called by
--      /api/cron/owner-checkins (the secret lives in Vault, so no extra Vercel
--      env var is needed)
--   6. checkin_get / checkin_respond / checkin_unsubscribe — token RPCs used by
--      the public /confirm page (no login needed; the token is the key)
--   7. pg_cron jobs that call the route on Monday and Wednesday morning

create extension if not exists pgcrypto with schema extensions;

-- 1 + 2 ------------------------------------------------------------------
alter table trucks add column if not exists schedule_confirmed_at timestamptz;
alter table trucks add column if not exists schedule_changed_at timestamptz;
alter table truck_owners add column if not exists reminders_off boolean not null default false;

-- 3 ----------------------------------------------------------------------
create table if not exists owner_checkins (
  id uuid primary key default gen_random_uuid(),
  truck_id uuid not null references trucks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('weekly', 'nudge')),
  week_start date not null,
  token text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  opened_at timestamptz,
  responded_at timestamptz,
  response text check (response in ('confirmed', 'off_this_week', 'unsubscribed')),
  unique (truck_id, user_id, kind, week_start)
);
create index if not exists owner_checkins_week_idx on owner_checkins (week_start, kind);

alter table owner_checkins enable row level security;
-- No policies: only the security-definer functions below touch this table.
revoke all on owner_checkins from anon, authenticated;

-- 4 ----------------------------------------------------------------------
create or replace function stamp_schedule_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update trucks
     set schedule_changed_at = now()
   where id = coalesce(new.truck_id, old.truck_id);
  return null;
end;
$$;
revoke execute on function stamp_schedule_changed() from public, anon, authenticated;

drop trigger if exists truck_schedules_stamp_changed on truck_schedules;
create trigger truck_schedules_stamp_changed
after insert or update or delete on truck_schedules
for each row execute function stamp_schedule_changed();

-- helper: Monday of the current week in Zurich --------------------------
create or replace function zurich_week_start()
returns date
language sql
stable
as $$
  select date_trunc('week', (now() at time zone 'Europe/Zurich'))::date;
$$;

create or replace function checkin_secret_ok(p_secret text)
returns boolean
language sql
stable
security definer
set search_path = public, vault
as $$
  select exists (
    select 1 from vault.decrypted_secrets
     where name = 'fmt_cron_secret'
       and decrypted_secret = p_secret
       and coalesce(p_secret, '') <> ''
  );
$$;
revoke execute on function checkin_secret_ok(text) from public, anon, authenticated;

-- 5 ----------------------------------------------------------------------
-- Creates this week's rows (idempotent) and returns every row of that kind
-- that still has to be sent. Unsent rows from a failed run are returned again.
create or replace function checkin_prepare(p_secret text, p_kind text)
returns table (
  checkin_id uuid,
  token text,
  email text,
  truck_id uuid,
  truck_name text,
  truck_slug text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_week date := zurich_week_start();
begin
  if not checkin_secret_ok(p_secret) then
    raise exception 'forbidden';
  end if;
  if p_kind not in ('weekly', 'nudge') then
    raise exception 'bad kind';
  end if;

  if p_kind = 'weekly' then
    insert into owner_checkins (truck_id, user_id, kind, week_start)
    select o.truck_id, o.user_id, 'weekly', v_week
      from truck_owners o
      join trucks t on t.id = o.truck_id
      join auth.users u on u.id = o.user_id
      left join profiles p on p.id = o.user_id
     where t.is_active
       and t.is_claimed
       and not coalesce(t.paused, false)
       and not o.reminders_off
       and not coalesce(p.deactivated, false)
       and u.email is not null
       and u.email_confirmed_at is not null
    on conflict do nothing;
  else
    -- Reminder only where the Monday mail went out and nothing happened since:
    -- no confirm / off answer and no schedule edit after it was sent.
    insert into owner_checkins (truck_id, user_id, kind, week_start)
    select w.truck_id, w.user_id, 'nudge', v_week
      from owner_checkins w
      join trucks t on t.id = w.truck_id
      join truck_owners o on o.truck_id = w.truck_id and o.user_id = w.user_id
     where w.kind = 'weekly'
       and w.week_start = v_week
       and w.sent_at is not null
       and w.responded_at is null
       and not o.reminders_off
       and coalesce(t.schedule_changed_at, '-infinity') < w.sent_at
       and coalesce(t.schedule_confirmed_at, '-infinity') < w.sent_at
       and not exists (
         select 1 from owner_checkins x
          where x.truck_id = w.truck_id
            and x.week_start = v_week
            and x.responded_at is not null
       )
    on conflict do nothing;
  end if;

  return query
  select c.id, c.token, u.email::text, t.id, t.name, t.slug
    from owner_checkins c
    join trucks t on t.id = c.truck_id
    join auth.users u on u.id = c.user_id
   where c.kind = p_kind
     and c.week_start = v_week
     and c.sent_at is null
   order by t.name;
end;
$$;
revoke execute on function checkin_prepare(text, text) from public;
grant execute on function checkin_prepare(text, text) to anon, authenticated;

create or replace function checkin_mark_sent(p_secret text, p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  if not checkin_secret_ok(p_secret) then
    raise exception 'forbidden';
  end if;
  update owner_checkins set sent_at = now()
   where id = any(p_ids) and sent_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function checkin_mark_sent(text, uuid[]) from public;
grant execute on function checkin_mark_sent(text, uuid[]) to anon, authenticated;

-- 6 ----------------------------------------------------------------------
create or replace function checkin_get(p_token text)
returns table (
  truck_id uuid,
  truck_name text,
  truck_slug text,
  week_start date,
  response text,
  responded_at timestamptz,
  is_current_week boolean
)
language plpgsql
security definer
set search_path = public
as $$
begin
  update owner_checkins set opened_at = coalesce(opened_at, now())
   where token = p_token;

  return query
  select t.id, t.name, t.slug, c.week_start, c.response, c.responded_at,
         c.week_start = zurich_week_start()
    from owner_checkins c
    join trucks t on t.id = c.truck_id
   where c.token = p_token;
end;
$$;
revoke execute on function checkin_get(text) from public;
grant execute on function checkin_get(text) to anon, authenticated;

create or replace function checkin_respond(p_token text, p_response text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row owner_checkins%rowtype;
begin
  if p_response not in ('confirmed', 'off_this_week') then
    raise exception 'bad response';
  end if;

  select * into v_row from owner_checkins where token = p_token;
  if not found or v_row.week_start <> zurich_week_start() then
    return false;
  end if;

  -- Answering one mail answers the whole week for that truck.
  update owner_checkins
     set response = p_response, responded_at = now()
   where truck_id = v_row.truck_id
     and week_start = v_row.week_start;

  if p_response = 'confirmed' then
    update trucks set schedule_confirmed_at = now() where id = v_row.truck_id;
  end if;
  return true;
end;
$$;
revoke execute on function checkin_respond(text, text) from public;
grant execute on function checkin_respond(text, text) to anon, authenticated;

create or replace function checkin_unsubscribe(p_token text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row owner_checkins%rowtype;
begin
  select * into v_row from owner_checkins where token = p_token;
  if not found then
    return false;
  end if;
  update truck_owners set reminders_off = true
   where truck_id = v_row.truck_id and user_id = v_row.user_id;
  update owner_checkins
     set response = coalesce(response, 'unsubscribed'),
         responded_at = coalesce(responded_at, now())
   where id = v_row.id;
  return true;
end;
$$;
revoke execute on function checkin_unsubscribe(text) from public;
grant execute on function checkin_unsubscribe(text) to anon, authenticated;

-- Read-only view for Claude's weekly report / Instagram picks (service role).
create or replace view owner_checkin_status with (security_invoker = true) as
select t.id as truck_id, t.name, t.slug, t.instagram,
       t.schedule_confirmed_at, t.schedule_changed_at,
       c.week_start, c.kind, c.sent_at, c.opened_at, c.response, c.responded_at
  from owner_checkins c
  join trucks t on t.id = c.truck_id;
revoke all on owner_checkin_status from anon, authenticated;

-- 7 (schedule) is set up separately with the secret, see
-- scripts/owner-checkins-cron.sql — it needs the live site URL and creates the
-- Vault secret, which must not live in git.

-- Trucks the public Instagram card may show this week: owner confirmed or
-- edited the tour since Monday and did not answer "not out this week".
create or replace function social_confirmed_truck_ids()
returns table (truck_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select t.id
    from trucks t
   where t.is_active and t.is_claimed and not coalesce(t.paused, false)
     and greatest(coalesce(t.schedule_confirmed_at, '-infinity'), coalesce(t.schedule_changed_at, '-infinity'))
         >= (zurich_week_start()::timestamp at time zone 'Europe/Zurich')
     and not exists (
       select 1 from owner_checkins c
        where c.truck_id = t.id and c.week_start = zurich_week_start() and c.response = 'off_this_week'
     );
$$;
revoke execute on function social_confirmed_truck_ids() from public;
grant execute on function social_confirmed_truck_ids() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Claim invites: one personal e-mail per unclaimed truck, ever. Sent only after
-- Stefano approved the address. Called from SQL by the weekly Claude task:
--   select fmt_send_claim_invite('<slug>', '<business email>');
-- The route re-checks the secret and sends a fixed bilingual template.
create table if not exists claim_invites (
  id uuid primary key default gen_random_uuid(),
  truck_id uuid not null unique references trucks(id) on delete cascade,
  email text not null,
  source_url text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
alter table claim_invites enable row level security;
revoke all on claim_invites from anon, authenticated;

create or replace function claim_invite_take(p_secret text, p_invite_id uuid)
returns table (email text, truck_name text, truck_slug text)
language plpgsql security definer set search_path = public as $$
begin
  if not checkin_secret_ok(p_secret) then raise exception 'forbidden'; end if;
  return query
  with u as (
    update claim_invites ci set sent_at = now()
      from trucks t
     where ci.id = p_invite_id and ci.sent_at is null and t.id = ci.truck_id and not t.is_claimed
    returning ci.email, t.name, t.slug
  )
  select u.email, u.name, u.slug from u;
end;
$$;
revoke execute on function claim_invite_take(text, uuid) from public;
grant execute on function claim_invite_take(text, uuid) to anon, authenticated;
