create table pilot.slot_watches (
  student uuid not null references pilot.profiles,
  slot uuid not null references pilot.slots on delete cascade,
  opened_at timestamptz,
  seen_at timestamptz,
  primary key (student, slot)
);
create index slot_watches_waiting on pilot.slot_watches(slot) where opened_at is null;
create table pilot.slot_push_devices (
  token text primary key check (token ~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{8,200}\]$'),
  student uuid not null references pilot.profiles
);
create index slot_push_devices_student on pilot.slot_push_devices(student);
create table pilot.slot_push_jobs (
  id bigint generated always as identity primary key,
  token text not null references pilot.slot_push_devices on delete cascade,
  student uuid not null,
  slot uuid not null,
  opened_at timestamptz not null,
  attempts integer not null default 0,
  retry_at timestamptz not null default now(),
  ticket text,
  unique (token, student, slot, opened_at),
  foreign key (student, slot) references pilot.slot_watches on delete cascade
);
create index slot_push_jobs_due on pilot.slot_push_jobs(retry_at);
alter table pilot.slot_watches enable row level security;
alter table pilot.slot_push_devices enable row level security;
alter table pilot.slot_push_jobs enable row level security;

create function pilot.slot_opened() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status = 'confirmed' and new.status = 'cancelled' then
    with opened as (
      update pilot.slot_watches w set opened_at = now(), seen_at = null
      from pilot.slots s
      where w.slot = new.slot and w.opened_at is null and w.student <> new.student
        and s.id = w.slot and s.published and s.starts_at > now()
      returning w.student, w.slot, w.opened_at
    )
    insert into pilot.slot_push_jobs(token, student, slot, opened_at)
    select d.token, w.student, w.slot, w.opened_at from opened w
    join pilot.slot_push_devices d on d.student = w.student
    on conflict do nothing;
  end if;
  return new;
end;
$$;
create trigger slot_opened after update of status on pilot.reservations
  for each row execute function pilot.slot_opened();

create function public.pilot_set_slot_watch(slot_id uuid, enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if not exists (select 1 from pilot.profiles where id = actor and role = 'student') then
    raise exception 'FORBIDDEN';
  end if;
  if slot_id is null or enabled is null then raise exception 'INVALID_INPUT'; end if;
  perform pg_advisory_xact_lock(97182, 1);
  if not enabled then
    delete from pilot.slot_watches where student = actor and slot = slot_id;
    return;
  end if;
  if not exists (
    select 1 from pilot.slots s join pilot.facilities f on f.id = s.facility
    join pilot.reservations r on r.slot = s.id and r.status = 'confirmed'
    where s.id = slot_id and s.published and s.starts_at > now()
      and s.starts_at <= now() + make_interval(days => f.advance_days) and r.student <> actor
  ) then raise exception 'SLOT_NOT_WATCHABLE'; end if;
  insert into pilot.slot_watches as w(student, slot) values (actor, slot_id)
  on conflict (student, slot) do update set opened_at = null, seen_at = null where w.opened_at is not null;
end;
$$;

create function public.pilot_slot_alerts() returns jsonb
language sql security definer stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(items) order by items.opened_at desc nulls last, items.starts_at), '[]'::jsonb)
  from (
    select w.slot as slot_id, s.facility as facility_id, f.name as facility_name, s.starts_at, w.opened_at, w.seen_at,
      not exists(select 1 from pilot.reservations r where r.slot = s.id and r.status = 'confirmed') as available
    from pilot.slot_watches w
    join pilot.profiles p on p.id = w.student and p.role = 'student'
    join pilot.slots s on s.id = w.slot
    join pilot.facilities f on f.id = s.facility
    where w.student = auth.uid() and s.published and s.starts_at > now()
  ) items
$$;

create function public.pilot_read_slot_alert(slot_id uuid) returns void
language sql security definer set search_path = '' as $$
  update pilot.slot_watches w set seen_at = coalesce(seen_at, now())
  where w.student = auth.uid() and w.slot = slot_id and w.opened_at is not null
$$;

create function public.pilot_slot_device(token_value text, enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if not exists (select 1 from pilot.profiles where id = actor and role = 'student') then
    raise exception 'FORBIDDEN';
  end if;
  if token_value is null or enabled is null then raise exception 'INVALID_INPUT'; end if;
  if enabled then
    insert into pilot.slot_push_devices(token, student) values (token_value, actor)
    on conflict (token) do update set student = excluded.student;
    delete from pilot.slot_push_jobs where token = token_value and student <> actor;
  else
    delete from pilot.slot_push_devices where token = token_value and student = actor;
  end if;
end;
$$;

create function public.pilot_claim_slot_push() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare jobs jsonb;
begin
  delete from pilot.slot_push_jobs as j
  using pilot.slots s, pilot.slot_watches w
  where j.slot = s.id and w.student = j.student and w.slot = j.slot
    and (s.starts_at <= now() or not s.published or w.opened_at is distinct from j.opened_at or j.attempts >= 8);
  with next as (
    select j.id from pilot.slot_push_jobs j
    where j.retry_at <= now() and (j.ticket is not null or not exists(
      select 1 from pilot.reservations r where r.slot = j.slot and r.status = 'confirmed'))
    order by j.retry_at, j.id limit 50 for update skip locked
  ), claimed as (
    update pilot.slot_push_jobs j set attempts = j.attempts + 1,
      retry_at = now() + interval '1 minute' * least(60, 2 ^ least(j.attempts, 6))
    from next where j.id = next.id
    returning j.id, j.token, j.slot, j.ticket
  )
  select coalesce(jsonb_agg(to_jsonb(claimed)), '[]'::jsonb) into jobs from claimed;
  return jobs;
end;
$$;

create function public.pilot_finish_slot_push(job_id bigint, outcome text, ticket_value text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if outcome = 'ticket' then
    update pilot.slot_push_jobs set ticket = ticket_value, attempts = 0, retry_at = now() + interval '15 minutes'
    where id = job_id and ticket is null;
  elsif outcome = 'unregistered' then
    delete from pilot.slot_push_devices d using pilot.slot_push_jobs j where j.id = job_id and d.token = j.token;
  elsif outcome = 'done' then
    delete from pilot.slot_push_jobs where id = job_id;
  end if;
end;
$$;

revoke all on function public.pilot_set_slot_watch(uuid,boolean), public.pilot_slot_alerts(),
  public.pilot_read_slot_alert(uuid), public.pilot_slot_device(text,boolean),
  public.pilot_claim_slot_push(), public.pilot_finish_slot_push(bigint,text,text) from public, anon, authenticated;
grant execute on function public.pilot_set_slot_watch(uuid,boolean), public.pilot_slot_alerts(),
  public.pilot_read_slot_alert(uuid), public.pilot_slot_device(text,boolean) to authenticated;
grant execute on function public.pilot_claim_slot_push(), public.pilot_finish_slot_push(bigint,text,text) to service_role;

create or replace function public.pilot_dashboard() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  profile pilot.profiles%rowtype;
begin
  select * into profile from pilot.profiles where id = actor;
  if not found then raise exception 'FORBIDDEN'; end if;

  return (
    with facilities as (
      select f.* from pilot.facilities f where profile.role = 'student'
        or exists(select 1 from pilot.staff_facilities sf where sf.facility = f.id and sf.member = actor)
    ), slots as (
      select s.*, r.id is not null as booked, f.name as facility_name, f.price from pilot.slots s
      join facilities f on f.id = s.facility
      left join pilot.reservations r on r.slot = s.id and r.status = 'confirmed'
      where s.starts_at > now() and (profile.role = 'staff'
        or (s.published and s.starts_at <= now() + make_interval(days => f.advance_days)))
    ), reservations as (
      select r.id, r.status, r.price, r.cancel_minutes, s.starts_at, f.name as facility_name,
        l.id as listing_id, p.name as student_name, f.id as facility
      from pilot.reservations r join pilot.slots s on s.id = r.slot
      join facilities f on f.id = s.facility join pilot.profiles p on p.id = r.student
      left join pilot.listings l on l.reservation = r.id
      where profile.role = 'staff' or r.student = actor
    ), listings as (
      select l.*, s.starts_at, f.id as facility_id, f.name as facility_name, p.name as owner_name, r.student = actor as mine,
        (select count(*) from pilot.applications where listing = l.id and status in ('accepted', 'settled')) as filled
      from pilot.listings l join pilot.reservations r on r.id = l.reservation
      join pilot.slots s on s.id = r.slot join facilities f on f.id = s.facility
      join pilot.profiles p on p.id = r.student
      where profile.role = 'student' and (
        (l.status = 'open' and s.starts_at > now()) or r.student = actor
        or exists(select 1 from pilot.applications a where a.listing = l.id and a.student = actor)
      )
    ), applications as (
      select a.id, a.listing, a.price, a.status, a.student = actor as mine, p.name as student_name
      from pilot.applications a join listings l on l.id = a.listing join pilot.profiles p on p.id = a.student
      where l.mine or a.student = actor
    ), movements as (
      select id, kind, amount, created_at from pilot.ledger where member = actor order by id desc limit 50
    )
    select jsonb_build_object(
      'profile', to_jsonb(profile), 'balance', pilot.balance(actor),
      'preferred_sports', coalesce((select to_jsonb(d.sports) from pilot.student_details d where d.member = actor), '[]'),
      'facilities', coalesce((select jsonb_agg(to_jsonb(f) order by f.name) from facilities f), '[]'),
      'slots', coalesce((select jsonb_agg(to_jsonb(s) order by s.starts_at) from slots s), '[]'),
      'reservations', coalesce((select jsonb_agg(to_jsonb(r) order by r.starts_at desc) from reservations r), '[]'),
      'listings', coalesce((select jsonb_agg(to_jsonb(l) order by l.starts_at) from listings l), '[]'),
      'applications', coalesce((select jsonb_agg(to_jsonb(a)) from applications a), '[]'),
      'movements', coalesce((select jsonb_agg(to_jsonb(m) order by m.id desc) from movements m), '[]')
    )
  );
end;
$$;
