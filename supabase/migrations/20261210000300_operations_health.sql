-- Operators see at a glance whether money and notifications are still flowing:
-- overdue settlement, stalled push delivery, and ledger rows that no longer add up.

create function pilot.ledger_drift() returns table (kind text, reference uuid)
language sql stable set search_path = '' as $$
  select 'application', a.id from pilot.applications a
  left join pilot.ledger l on l.reference = a.id
    and l.kind in ('application_hold', 'application_release', 'listing_income', 'platform_fee')
  group by a.id
  having coalesce(sum(l.amount), 0) <> case when a.status in ('pending', 'accepted') then -a.price else 0 end
  union all
  select 'reservation', r.id from pilot.reservations r
  left join pilot.ledger l on l.reference = r.id and l.kind in ('reservation_charge', 'reservation_refund')
  group by r.id
  having coalesce(sum(l.amount), 0) <> case when r.status = 'confirmed' then -r.price else 0 end
  union all
  select 'balance', member from pilot.ledger where member is not null group by member having sum(amount) < 0
$$;

create function public.pilot_operations_health() returns jsonb
language plpgsql security definer stable set search_path = '' as $$
declare
  settlement jsonb;
begin
  if not pilot.can_manage_offers() then raise exception 'FORBIDDEN'; end if;
  -- pg_cron is absent in plain PostgreSQL test databases.
  if to_regclass('cron.job_run_details') is not null then
    execute $q$
      select jsonb_build_object('status', d.status, 'at', d.end_time)
      from cron.job_run_details d join cron.job j on j.jobid = d.jobid
      where j.jobname = 'zemin-settle-listings' order by d.runid desc limit 1
    $q$ into settlement;
  end if;
  return jsonb_build_object(
    'checked_at', now(),
    'overdue_listings', (select count(*) from pilot.listings l join pilot.reservations r on r.id = l.reservation
      join pilot.slots s on s.id = r.slot where l.status = 'open' and s.starts_at < now() - interval '5 minutes'),
    'stale_pushes', (select count(*) from pilot.slot_push_jobs where retry_at < now() - interval '10 minutes'),
    'ledger_drift', (select count(*) from pilot.ledger_drift()),
    'settlement', settlement
  );
end;
$$;

revoke all on function pilot.ledger_drift() from public, anon, authenticated;
revoke all on function public.pilot_operations_health() from public, anon, authenticated;
grant execute on function public.pilot_operations_health() to authenticated;
