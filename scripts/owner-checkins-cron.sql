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
