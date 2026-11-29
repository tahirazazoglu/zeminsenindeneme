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
