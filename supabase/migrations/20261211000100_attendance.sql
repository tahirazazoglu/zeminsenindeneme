-- Attendance: staff mark who came to a booked hour. Repeated no-shows pause new bookings and
-- applications for a while, so prime hours are not held by players who do not turn up.
-- Money is deliberately untouched: settlement and refunds do not depend on attendance.

create table pilot.attendance (
  reservation uuid not null references pilot.reservations,
  student uuid not null references pilot.profiles,
  status text not null check (status in ('attended', 'no_show')),
  marked_by uuid not null references pilot.profiles,
  marked_at timestamptz not null default now(),
  primary key (reservation, student)
);
create index attendance_student on pilot.attendance(student) where status = 'no_show';
alter table pilot.attendance enable row level security;

-- Two no-shows within 30 days pause the student until the older of those two ages out.
create function pilot.suspended_until(member_id uuid) returns timestamptz
language sql stable set search_path = '' as $$
  select s.starts_at + interval '30 days'
  from pilot.attendance a
  join pilot.reservations r on r.id = a.reservation
  join pilot.slots s on s.id = r.slot
  where a.student = member_id and a.status = 'no_show' and s.starts_at > now() - interval '30 days'
  order by s.starts_at desc
  offset 1 limit 1
$$;

create function pilot.block_suspended() returns trigger
language plpgsql set search_path = '' as $$
begin
  if pilot.suspended_until(new.student) > now() then raise exception 'BOOKING_SUSPENDED'; end if;
  return new;
end;
$$;
create trigger reservations_block_suspended before insert on pilot.reservations
  for each row execute function pilot.block_suspended();
create trigger applications_block_suspended before insert on pilot.applications
  for each row execute function pilot.block_suspended();

-- Everyone expected on the pitch: the booker and the teammates the booker accepted.
create function pilot.participants(reservation_id uuid)
returns table (student uuid, name text, role text)
language sql stable set search_path = '' as $$
  select r.student, p.name, 'owner' from pilot.reservations r join pilot.profiles p on p.id = r.student
  where r.id = reservation_id
  union all
  select a.student, p.name, 'teammate' from pilot.listings l
  join pilot.applications a on a.listing = l.id and a.status in ('accepted', 'settled')
  join pilot.profiles p on p.id = a.student
  where l.reservation = reservation_id
$$;

create function public.pilot_attendance(facility_id uuid) returns jsonb
language plpgsql security definer stable set search_path = '' as $$
begin
  if not exists (
    select 1 from pilot.staff_facilities sf join pilot.profiles p on p.id = sf.member and p.role = 'staff'
    where sf.member = auth.uid() and sf.facility = facility_id
  ) then raise exception 'FORBIDDEN'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'starts_at', s.starts_at,
      'participants', (
        select jsonb_agg(jsonb_build_object('student', x.student, 'name', x.name, 'role', x.role, 'status', a.status)
          order by x.role = 'teammate', x.name)
        from pilot.participants(r.id) x
        left join pilot.attendance a on a.reservation = r.id and a.student = x.student
      )
    ) order by s.starts_at), '[]'::jsonb)
    from pilot.reservations r join pilot.slots s on s.id = r.slot
    where s.facility = facility_id and r.status = 'confirmed'
      and s.starts_at <= now() + interval '15 minutes' and s.starts_at > now() - interval '24 hours'
  );
end;
$$;

create function public.pilot_mark_attendance(reservation_id uuid, student_id uuid, attended boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  start_time timestamptz;
begin
  if reservation_id is null or student_id is null or attended is null then raise exception 'INVALID_INPUT'; end if;
  select s.starts_at into start_time from pilot.reservations r join pilot.slots s on s.id = r.slot
  join pilot.staff_facilities sf on sf.facility = s.facility and sf.member = actor
  join pilot.profiles p on p.id = actor and p.role = 'staff'
  where r.id = reservation_id and r.status = 'confirmed';
  if not found then raise exception 'FORBIDDEN'; end if;
  if start_time > now() + interval '15 minutes' or start_time <= now() - interval '24 hours'
    then raise exception 'ATTENDANCE_CLOSED'; end if;
  if not exists (select 1 from pilot.participants(reservation_id) where student = student_id)
    then raise exception 'FORBIDDEN'; end if;
  insert into pilot.attendance(reservation, student, status, marked_by)
  values (reservation_id, student_id, case when attended then 'attended' else 'no_show' end, actor)
  on conflict (reservation, student) do update set status = excluded.status, marked_by = excluded.marked_by, marked_at = now();
end;
$$;

-- A student's own record: what was marked and whether new bookings are paused.
create function public.pilot_my_standing() returns jsonb
language plpgsql security definer stable set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if not exists (select 1 from pilot.profiles where id = actor and role = 'student') then raise exception 'FORBIDDEN'; end if;
  return jsonb_build_object(
    'suspended_until', (select case when value > now() then value end from pilot.suspended_until(actor) value),
    'recent_no_shows', (select count(*) from pilot.attendance a join pilot.reservations r on r.id = a.reservation
      join pilot.slots s on s.id = r.slot where a.student = actor and a.status = 'no_show' and s.starts_at > now() - interval '30 days'),
    'attendance', coalesce((select jsonb_agg(jsonb_build_object('reservation', a.reservation, 'status', a.status))
      from pilot.attendance a where a.student = actor), '[]'::jsonb)
  );
end;
$$;

revoke all on function pilot.suspended_until(uuid), pilot.block_suspended(), pilot.participants(uuid)
  from public, anon, authenticated;
revoke all on function public.pilot_attendance(uuid), public.pilot_mark_attendance(uuid, uuid, boolean), public.pilot_my_standing()
  from public, anon, authenticated;
grant execute on function public.pilot_attendance(uuid), public.pilot_mark_attendance(uuid, uuid, boolean), public.pilot_my_standing()
  to authenticated;
