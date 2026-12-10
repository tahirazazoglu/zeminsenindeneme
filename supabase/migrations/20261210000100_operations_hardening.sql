-- Operations and hardening for the closed pilot.
-- * Students can withdraw a pending application; filling a listing releases the remaining holds.
-- * Staff can cancel a booked hour with a reason (weather, maintenance) and refund everyone involved.
-- * Staff can publish many hours in one request.
-- * Fair-use limits: active bookings per facility and listing prices bounded by the court fee.
-- * Payload fields are validated up front so callers get domain error codes instead of raw SQL errors.

alter table pilot.applications drop constraint applications_status_check;
alter table pilot.applications add constraint applications_status_check
  check (status in ('pending', 'accepted', 'rejected', 'refunded', 'expired', 'settled', 'withdrawn'));

alter table pilot.reservations
  add column cancelled_by text check (cancelled_by in ('student', 'staff')),
  add column cancel_reason text check (char_length(cancel_reason) between 3 and 200);
update pilot.reservations set cancelled_by = 'student' where status = 'cancelled' and cancelled_by is null;

alter table pilot.facilities
  add column max_active_per_student integer not null default 3 check (max_active_per_student between 1 and 20);

alter table pilot.requests add column created_at timestamptz not null default now();
create index requests_created on pilot.requests(created_at);

create index applications_student on pilot.applications(student);
create index applications_listing_status on pilot.applications(listing, status);
create index listings_open on pilot.listings(reservation) where status = 'open';
create index ledger_member_recent on pilot.ledger(member, id desc);
drop index pilot.ledger_member;

create function pilot.as_uuid(value text) returns uuid
language sql immutable set search_path = '' as $$
  select case when value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then value::uuid end
$$;

create function pilot.as_integer(value jsonb) returns integer
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(value) = 'number' and value::text ~ '^-?[0-9]{1,9}$' then value::text::integer end
$$;

create function pilot.as_boolean(value jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(value) = 'boolean' then value::text::boolean end
$$;

-- One failing listing must not block every other write that runs settlement first.
create or replace function pilot.settle_due() returns void
language plpgsql set search_path = '' as $$
declare
  item record;
  request pilot.applications%rowtype;
begin
  perform pg_advisory_xact_lock(97182, 1);
  for item in
    select l.id, r.student as owner from pilot.listings l
    join pilot.reservations r on r.id = l.reservation
    join pilot.slots s on s.id = r.slot
    where l.status = 'open' and s.starts_at <= clock_timestamp()
  loop
    begin
      for request in select * from pilot.applications where listing = item.id and status in ('pending', 'accepted')
      loop
        if request.status = 'accepted' then
          insert into pilot.ledger(member, kind, reference, amount) values
            (item.owner, 'listing_income', request.id, request.price - 500),
            (null, 'platform_fee', request.id, 500);
          update pilot.applications set status = 'settled' where id = request.id;
        else
          insert into pilot.ledger(member, kind, reference, amount)
            values (request.student, 'application_release', request.id, request.price);
          update pilot.applications set status = 'expired' where id = request.id;
        end if;
      end loop;
      update pilot.listings set status = 'settled' where id = item.id;
    exception when others then
      raise warning 'settle_due skipped listing %: %', item.id, sqlstate;
    end;
  end loop;
end;
$$;

create function pilot.release_listing(listing_id uuid, final_status text) returns void
language sql set search_path = '' as $$
  with released as (
    update pilot.applications set status = final_status
    where listing = listing_id and status in ('pending', 'accepted') returning id, student, price
  )
  insert into pilot.ledger(member, kind, reference, amount)
    select student, 'application_release', id, price from released;
$$;

create or replace function public.pilot_action(operation text, payload jsonb, request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_role text;
  previous pilot.requests%rowtype;
  court pilot.facilities%rowtype;
  slot_row pilot.slots%rowtype;
  booking pilot.reservations%rowtype;
  listing_row pilot.listings%rowtype;
  application pilot.applications%rowtype;
  result_id uuid;
  result jsonb;
  extra jsonb := '{}';
  start_time timestamptz;
  target uuid;
  accepted boolean;
  observed_at timestamptz;
  amount integer;
  capacity integer;
  advance integer;
  cancel_window integer;
  active_limit integer;
  reason text;
  description text;
  item jsonb;
  created integer := 0;
begin
  select role into actor_role from pilot.profiles where id = actor;
  if actor_role is null then raise exception 'FORBIDDEN'; end if;
  if request_id is null or operation is null or jsonb_typeof(payload) is distinct from 'object' then
    raise exception 'INVALID_INPUT';
  end if;
  target := pilot.as_uuid(payload->>'id');
  if target is null then raise exception 'INVALID_INPUT'; end if;

  -- The closed pilot serializes writes, including settlement and wallet movements.
  perform pg_advisory_xact_lock(97182, 1);
  select * into previous from pilot.requests where member = actor and id = request_id;
  if found then
    if previous.action <> operation or previous.input <> payload then raise exception 'REQUEST_REUSED'; end if;
    return previous.result;
  end if;
  perform pilot.settle_due();
  observed_at := clock_timestamp();

  if operation in ('facility_rules', 'add_slot', 'add_slots', 'publish_slot', 'staff_cancel') then
    if actor_role <> 'staff' then raise exception 'FORBIDDEN'; end if;
    if operation = 'publish_slot' then
      select * into slot_row from pilot.slots where id = target;
    elsif operation = 'staff_cancel' then
      select * into booking from pilot.reservations where id = target;
      select * into slot_row from pilot.slots where id = booking.slot;
    end if;
    select f.* into court from pilot.facilities f join pilot.staff_facilities sf on sf.facility = f.id
      where sf.member = actor
        and f.id = case when operation in ('publish_slot', 'staff_cancel') then slot_row.facility else target end;
    if not found then raise exception 'FORBIDDEN'; end if;

    if operation = 'facility_rules' then
      amount := pilot.as_integer(payload->'price');
      advance := pilot.as_integer(payload->'advance_days');
      cancel_window := pilot.as_integer(payload->'cancel_minutes');
      active_limit := coalesce(pilot.as_integer(payload->'max_active_per_student'), court.max_active_per_student);
      if amount is null or amount not between 0 and 10000000 or advance is null or advance not between 1 and 30
        or cancel_window is null or cancel_window not between 0 and 1440 or active_limit not between 1 and 20
        or (payload ? 'max_active_per_student' and pilot.as_integer(payload->'max_active_per_student') is null)
        then raise exception 'INVALID_INPUT'; end if;
      update pilot.facilities set price = amount, advance_days = advance, cancel_minutes = cancel_window,
        max_active_per_student = active_limit
      where id = court.id returning id into result_id;
    elsif operation = 'add_slot' then
      begin
        start_time := (payload->>'starts_at')::timestamptz;
      exception when others then raise exception 'INVALID_SLOT';
      end;
      if start_time is null or start_time <= observed_at or extract(epoch from start_time)::numeric % 3600 <> 0
        then raise exception 'INVALID_SLOT'; end if;
      insert into pilot.slots(facility, starts_at) values (court.id, start_time) returning id into result_id;
    elsif operation = 'add_slots' then
      if jsonb_typeof(payload->'starts_at') is distinct from 'array'
        or jsonb_array_length(payload->'starts_at') not between 1 and 200 then raise exception 'INVALID_INPUT'; end if;
      for item in select value from jsonb_array_elements(payload->'starts_at')
      loop
        begin
          start_time := (item #>> '{}')::timestamptz;
        exception when others then raise exception 'INVALID_SLOT';
        end;
        if start_time is null or start_time <= observed_at or extract(epoch from start_time)::numeric % 3600 <> 0
          then raise exception 'INVALID_SLOT'; end if;
        insert into pilot.slots(facility, starts_at) values (court.id, start_time) on conflict do nothing;
        if found then created := created + 1; end if;
      end loop;
      result_id := court.id;
      extra := jsonb_build_object('created', created);
    elsif operation = 'publish_slot' then
      accepted := pilot.as_boolean(payload->'published');
      if accepted is null then raise exception 'INVALID_INPUT'; end if;
      if slot_row.id is null or slot_row.starts_at <= observed_at then raise exception 'INVALID_SLOT'; end if;
      if exists(select 1 from pilot.reservations where slot = slot_row.id and status = 'confirmed')
        then raise exception 'SLOT_TAKEN'; end if;
      update pilot.slots set published = accepted where id = slot_row.id returning id into result_id;
    else
      reason := btrim(regexp_replace(payload->>'reason', '[[:space:]]+', ' ', 'g'));
      if reason is null or char_length(reason) not between 3 and 200 then raise exception 'INVALID_INPUT'; end if;
      if booking.status is distinct from 'confirmed' then raise exception 'FORBIDDEN'; end if;
      if slot_row.starts_at <= observed_at then raise exception 'CANCELLATION_CLOSED'; end if;
      -- Close the hour first so watchers are not told that a cancelled hour has opened up.
      update pilot.slots set published = false where id = slot_row.id;
      update pilot.reservations set status = 'cancelled', cancelled_by = 'staff', cancel_reason = reason where id = target;
      insert into pilot.ledger(member, kind, reference, amount) values (booking.student, 'reservation_refund', target, booking.price);
      update pilot.listings set status = 'cancelled' where reservation = target returning id into listing_row.id;
      if listing_row.id is not null then perform pilot.release_listing(listing_row.id, 'refunded'); end if;
      result_id := target;
    end if;
  else
    if actor_role <> 'student' then raise exception 'FORBIDDEN'; end if;
    case operation
      when 'reserve' then
        amount := pilot.as_integer(payload->'price');
        if amount is null then raise exception 'INVALID_INPUT'; end if;
        select * into slot_row from pilot.slots where id = target;
        select * into court from pilot.facilities where id = slot_row.facility;
        if slot_row.id is null or not slot_row.published or slot_row.starts_at <= observed_at
          or slot_row.starts_at > observed_at + make_interval(days => court.advance_days)
          then raise exception 'INVALID_SLOT'; end if;
        if exists(select 1 from pilot.reservations where slot = target and status = 'confirmed')
          then raise exception 'SLOT_TAKEN'; end if;
        if amount is distinct from court.price then raise exception 'PRICE_CHANGED'; end if;
        if (select count(*) from pilot.reservations r join pilot.slots s on s.id = r.slot
            where r.student = actor and r.status = 'confirmed' and s.facility = court.id and s.starts_at > observed_at)
          >= court.max_active_per_student then raise exception 'BOOKING_LIMIT'; end if;
        if pilot.balance(actor) < court.price then raise exception 'INSUFFICIENT_BALANCE'; end if;
        insert into pilot.reservations(slot, student, price, cancel_minutes)
          values (target, actor, court.price, court.cancel_minutes) returning id into result_id;
        insert into pilot.ledger(member, kind, reference, amount) values (actor, 'reservation_charge', result_id, -court.price);
      when 'cancel' then
        select * into booking from pilot.reservations where id = target and student = actor and status = 'confirmed';
        if not found then raise exception 'FORBIDDEN'; end if;
        select starts_at into start_time from pilot.slots where id = booking.slot;
        if start_time <= observed_at or start_time < observed_at + make_interval(mins => booking.cancel_minutes)
          then raise exception 'CANCELLATION_CLOSED'; end if;
        update pilot.reservations set status = 'cancelled', cancelled_by = 'student' where id = target;
        insert into pilot.ledger(member, kind, reference, amount) values (actor, 'reservation_refund', target, booking.price);
        update pilot.listings set status = 'cancelled' where reservation = target returning id into result_id;
        if result_id is not null then perform pilot.release_listing(result_id, 'refunded'); end if;
        result_id := target;
      when 'create_listing' then
        capacity := pilot.as_integer(payload->'capacity');
        amount := pilot.as_integer(payload->'price');
        description := btrim(payload->>'description');
        if capacity is null or capacity not between 1 and 30 or amount is null or amount not between 500 and 10000000
          or description is null or char_length(description) not between 1 and 300 then raise exception 'INVALID_INPUT'; end if;
        select r.* into booking from pilot.reservations r join pilot.slots s on s.id = r.slot
          where r.id = target and r.student = actor and r.status = 'confirmed' and s.starts_at > observed_at;
        if not found then raise exception 'FORBIDDEN'; end if;
        if exists(select 1 from pilot.listings where reservation = target) then raise exception 'ALREADY_EXISTS'; end if;
        -- Teammates may cover the court fee and the service fee, not pay the owner a profit.
        if amount::bigint * capacity > booking.price::bigint + 500 * capacity then raise exception 'LISTING_PRICE_LIMIT'; end if;
        insert into pilot.listings(reservation, capacity, price, description)
          values (target, capacity, amount, description) returning id into result_id;
      when 'apply' then
        select l.* into listing_row from pilot.listings l join pilot.reservations r on r.id = l.reservation
          join pilot.slots s on s.id = r.slot where l.id = target and l.status = 'open'
          and r.status = 'confirmed' and r.student <> actor and s.starts_at > observed_at;
        if not found then raise exception 'FORBIDDEN'; end if;
        if exists(select 1 from pilot.applications where listing = target and student = actor)
          then raise exception 'ALREADY_EXISTS'; end if;
        if (select count(*) from pilot.applications where listing = target and status = 'accepted') >= listing_row.capacity
          then raise exception 'LISTING_FULL'; end if;
        if pilot.balance(actor) < listing_row.price then raise exception 'INSUFFICIENT_BALANCE'; end if;
        insert into pilot.applications(listing, student, price) values (target, actor, listing_row.price) returning id into result_id;
        insert into pilot.ledger(member, kind, reference, amount) values (actor, 'application_hold', result_id, -listing_row.price);
      when 'withdraw' then
        update pilot.applications set status = 'withdrawn'
          where id = target and student = actor and status = 'pending' returning * into application;
        if not found then raise exception 'FORBIDDEN'; end if;
        insert into pilot.ledger(member, kind, reference, amount) values (actor, 'application_release', target, application.price);
        result_id := target;
      when 'decide' then
        accepted := pilot.as_boolean(payload->'accepted');
        if accepted is null then raise exception 'INVALID_INPUT'; end if;
        select a.* into application from pilot.applications a join pilot.listings l on l.id = a.listing
          join pilot.reservations r on r.id = l.reservation join pilot.slots s on s.id = r.slot
          where a.id = target and a.status = 'pending' and l.status = 'open'
          and r.student = actor and r.status = 'confirmed' and s.starts_at > observed_at;
        if not found then raise exception 'FORBIDDEN'; end if;
        select * into listing_row from pilot.listings where id = application.listing;
        if accepted and (select count(*) from pilot.applications where listing = application.listing and status = 'accepted') >= listing_row.capacity
          then raise exception 'LISTING_FULL'; end if;
        update pilot.applications set status = case when accepted then 'accepted' else 'rejected' end where id = target;
        if not accepted then
          insert into pilot.ledger(member, kind, reference, amount)
            values (application.student, 'application_release', target, application.price);
        elsif (select count(*) from pilot.applications where listing = application.listing and status = 'accepted') >= listing_row.capacity then
          -- A full listing cannot accept anyone else, so the remaining holds go back now instead of at kick-off.
          with released as (
            update pilot.applications set status = 'rejected'
            where listing = application.listing and status = 'pending' returning id, student, price
          )
          insert into pilot.ledger(member, kind, reference, amount)
            select student, 'application_release', id, price from released;
        end if;
        result_id := target;
      else raise exception 'INVALID_INPUT';
    end case;
  end if;

  result := jsonb_build_object('id', result_id) || extra;
  insert into pilot.requests(member, id, action, input, result) values (actor, request_id, operation, payload, result);
  return result;
end;
$$;

create or replace function public.pilot_dashboard() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  profile pilot.profiles%rowtype;
  today timestamptz := date_trunc('day', now() at time zone 'Europe/Istanbul') at time zone 'Europe/Istanbul';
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
      where (profile.role = 'staff' and s.starts_at >= today)
        or (profile.role = 'student' and s.starts_at > now() and s.published
          and s.starts_at <= now() + make_interval(days => f.advance_days))
    ), reservations as (
      select r.id, r.status, r.price, r.cancel_minutes, r.cancelled_by, r.cancel_reason, s.starts_at, f.name as facility_name,
        l.id as listing_id, p.name as student_name, f.id as facility,
        case when profile.role = 'staff' then coalesce((
          select jsonb_agg(tp.name order by tp.name) from pilot.applications ta join pilot.profiles tp on tp.id = ta.student
          where ta.listing = l.id and ta.status in ('accepted', 'settled')
        ), '[]') end as team
      from pilot.reservations r join pilot.slots s on s.id = r.slot
      join facilities f on f.id = s.facility join pilot.profiles p on p.id = r.student
      left join pilot.listings l on l.reservation = r.id
      where (profile.role = 'staff' and s.starts_at >= now() - interval '30 days') or r.student = actor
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

-- Two index-friendly branches instead of one OR across joined tables.
create or replace function pilot.team_contacts(actor uuid)
returns table (
  application uuid, other_name text, facility_name text, starts_at timestamptz, writable boolean
)
language sql stable set search_path = '' as $$
  select a.id, p.name, f.name, s.starts_at,
    a.status in ('pending', 'accepted') and l.status = 'open' and r.status = 'confirmed' and s.starts_at > now()
  from pilot.applications a
  join pilot.listings l on l.id = a.listing
  join pilot.reservations r on r.id = l.reservation
  join pilot.slots s on s.id = r.slot
  join pilot.facilities f on f.id = s.facility
  join pilot.profiles p on p.id = r.student
  join pilot.profiles viewer on viewer.id = actor and viewer.role = 'student'
  where a.student = actor
  union all
  select a.id, p.name, f.name, s.starts_at,
    a.status in ('pending', 'accepted') and l.status = 'open' and r.status = 'confirmed' and s.starts_at > now()
  from pilot.reservations r
  join pilot.listings l on l.reservation = r.id
  join pilot.applications a on a.listing = l.id
  join pilot.slots s on s.id = r.slot
  join pilot.facilities f on f.id = s.facility
  join pilot.profiles p on p.id = a.student
  join pilot.profiles viewer on viewer.id = actor and viewer.role = 'student'
  where r.student = actor
$$;

-- Reject bidirectional overrides and zero-width characters that can disguise a name.
create or replace function public.pilot_update_display_name(display_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  cleaned text := btrim(regexp_replace(display_name, '[[:space:]]+', ' ', 'g'));
begin
  if actor is null then raise exception 'FORBIDDEN'; end if;
  if cleaned is null or char_length(cleaned) not between 2 and 60 or cleaned ~ '[[:cntrl:]]'
    or cleaned ~ '[​-‏‪-‮⁠-⁩﻿]' then
    raise exception 'INVALID_DISPLAY_NAME';
  end if;
  update pilot.profiles set name = cleaned where id = actor;
  if not found then raise exception 'FORBIDDEN'; end if;
  return cleaned;
end;
$$;

create or replace function public.campus_offer_action(operation text, payload jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  row_id uuid;
  campaign_row pilot.campus_campaigns%rowtype;
  placement_start timestamptz;
  placement_end timestamptz;
begin
  if not pilot.can_manage_offers() then raise exception 'FORBIDDEN'; end if;

  row_id := nullif(payload->>'id', '')::uuid;
  if operation = 'business' then
    insert into pilot.partner_businesses(id, name, category, address, longitude, latitude, active)
    values (coalesce(row_id, gen_random_uuid()), btrim(payload->>'name'), payload->>'category', btrim(payload->>'address'),
      (payload->>'longitude')::double precision, (payload->>'latitude')::double precision, (payload->>'active')::boolean)
    on conflict (id) do update set name = excluded.name, category = excluded.category, address = excluded.address,
      longitude = excluded.longitude, latitude = excluded.latitude, active = excluded.active
    returning id into row_id;
  elsif operation = 'campaign' then
    insert into pilot.campus_campaigns(id, business, title, description, terms, code, starts_at, ends_at, published)
    values (coalesce(row_id, gen_random_uuid()), (payload->>'business')::uuid, btrim(payload->>'title'),
      btrim(payload->>'description'), btrim(payload->>'terms'), nullif(btrim(payload->>'code'), ''),
      (payload->>'starts_at')::timestamptz, (payload->>'ends_at')::timestamptz, (payload->>'published')::boolean)
    on conflict (id) do update set business = excluded.business, title = excluded.title, description = excluded.description,
      terms = excluded.terms, code = excluded.code, starts_at = excluded.starts_at, ends_at = excluded.ends_at, published = excluded.published
    returning id into row_id;
  elsif operation = 'placement' then
    select * into campaign_row from pilot.campus_campaigns where id = (payload->>'campaign')::uuid;
    placement_start := (payload->>'starts_at')::timestamptz;
    placement_end := (payload->>'ends_at')::timestamptz;
    if not found or placement_start is null or placement_end is null or placement_start < campaign_row.starts_at
      or placement_end > campaign_row.ends_at or placement_end <= now() then
      raise exception 'INVALID_PLACEMENT_WINDOW';
    end if;
    insert into pilot.campaign_placements(campaign, starts_at, ends_at, amount, payment_reference, confirmed_by)
    values (campaign_row.id, placement_start, placement_end, (payload->>'amount')::integer,
      btrim(payload->>'payment_reference'), auth.uid()) returning id into row_id;
  elsif operation = 'cancel_placement' then
    update pilot.campaign_placements set cancelled_at = coalesce(cancelled_at, now()) where id = row_id returning id into row_id;
    if not found then raise exception 'NOT_FOUND'; end if;
  else
    raise exception 'INVALID_INPUT';
  end if;
  return row_id;
end;
$$;

-- Cashiers of a business that was taken off the platform lose its report, as they lose its checkout.
create or replace function public.campus_offer_report(business_id uuid) returns jsonb
language plpgsql security definer stable set search_path = '' as $$
begin
  if not (
    pilot.can_manage_offers() or exists (
      select 1 from pilot.business_cashiers a
      join pilot.profiles p on p.id = a.member and p.role = 'staff'
      join pilot.partner_businesses b on b.id = a.business and b.active
      where a.member = auth.uid() and a.business = business_id
    )
  ) then raise exception 'FORBIDDEN'; end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'title', c.title, 'starts_at', c.starts_at, 'ends_at', c.ends_at,
      'views', e.views, 'map_visits', e.map_visits, 'saves', e.saves,
      'redemptions', r.redemptions, 'verified_redemption', c.verified_redemption
    ) order by c.ends_at desc, c.id), '[]'::jsonb)
    from pilot.campus_campaigns c
    cross join lateral (
      select count(*) filter (where action = 'view') as views, count(*) filter (where action = 'map') as map_visits,
        count(*) filter (where action = 'save') as saves
      from pilot.offer_engagement where campaign = c.id
    ) e
    cross join lateral (
      select count(*) as redemptions from pilot.offer_redemptions where campaign = c.id and redeemed_at is not null
    ) r
    where c.business = business_id
  );
end;
$$;

-- Idempotency keys only need to outlive client retries.
create function pilot.purge_requests() returns integer
language sql set search_path = '' as $$
  with purged as (delete from pilot.requests where created_at < now() - interval '30 days' returning 1)
  select count(*)::integer from purged;
$$;

revoke all on function pilot.as_uuid(text), pilot.as_integer(jsonb), pilot.as_boolean(jsonb),
  pilot.release_listing(uuid, text), pilot.purge_requests() from public, anon, authenticated;
