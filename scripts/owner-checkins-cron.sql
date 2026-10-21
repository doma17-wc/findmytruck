-- Owner check-in schedule (run once in the Supabase SQL editor or via MCP).
-- Creates the shared secret in Vault (never stored in git) and two pg_cron
-- jobs that call the site's mailer route:
--   Monday    06:15 UTC (08:15 summer / 07:15 winter, Zurich)  -> "weekly"
--   Wednesday 07:15 UTC (09:15 summer / 08:15 winter, Zurich)  -> "nudge"
-- Safe to re-run.

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'fmt_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'fmt_cron_secret',
                                'FindMyTruck: pg_cron -> /api/cron/owner-checkins');
  end if;
end $$;

create or replace function public.fmt_call_owner_checkins(p_kind text)
returns bigint
language sql
security definer
set search_path = public, vault, net
as $$
  select net.http_post(
    url := 'https://findmytruck.ch/api/cron/owner-checkins',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'fmt_cron_secret')
    ),
    body := jsonb_build_object('kind', p_kind),
    timeout_milliseconds := 120000
  );
$$;
revoke execute on function public.fmt_call_owner_checkins(text) from public, anon, authenticated;

select cron.schedule('fmt-owner-checkins-weekly', '15 6 * * 1', $$select public.fmt_call_owner_checkins('weekly')$$);
select cron.schedule('fmt-owner-checkins-nudge', '15 7 * * 3', $$select public.fmt_call_owner_checkins('nudge')$$);

-- Claim invite sender (used by the weekly Claude task after Stefano's "ok").
create or replace function public.fmt_send_claim_invite(p_slug text, p_email text, p_source text default null)
returns text
language plpgsql
security definer
set search_path = public, vault, net
as $$
declare
  v_truck trucks%rowtype;
  v_id uuid;
begin
  select * into v_truck from trucks where slug = p_slug;
  if not found then return 'no such truck'; end if;
  if v_truck.is_claimed then return 'already claimed'; end if;
  if p_email !~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then return 'bad email'; end if;

  insert into claim_invites (truck_id, email, source_url) values (v_truck.id, lower(p_email), p_source)
  on conflict (truck_id) do nothing
  returning id into v_id;
  if v_id is null then return 'already invited'; end if;

  perform net.http_post(
    url := 'https://findmytruck.ch/api/cron/claim-invite',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'fmt_cron_secret')
    ),
    body := jsonb_build_object('inviteId', v_id),
    timeout_milliseconds := 30000
  );
  return 'queued';
end;
$$;
revoke execute on function public.fmt_send_claim_invite(text, text, text) from public, anon, authenticated;
