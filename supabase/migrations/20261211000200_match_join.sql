-- Joining a match: the owner chooses per listing whether players join directly (the default) or
-- need approval, and nobody can hold a place in two matches, or a match and their own booking, at one hour.

-- Listings opened before this change asked for approval; keep them that way.
alter table pilot.listings add column approval boolean not null default true;
alter table pilot.listings alter column approval set default false;

create or replace function pilot.listing_start(listing uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select s.starts_at from pilot.listings l join pilot.reservations r on r.id = l.reservation
    join pilot.slots s on s.id = r.slot where l.id = listing
$$;
revoke all on function pilot.listing_start(uuid) from public, anon, authenticated;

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
        -- approval: the owner accepts each player; otherwise anyone joins straight away while places remain.
        accepted := case when payload ? 'approval' then pilot.as_boolean(payload->'approval') else false end;
        if capacity is null or capacity not between 1 and 30 or amount is null or amount not between 500 and 10000000
          or description is null or char_length(description) not between 1 and 300 or accepted is null then raise exception 'INVALID_INPUT'; end if;
        select r.* into booking from pilot.reservations r join pilot.slots s on s.id = r.slot
          where r.id = target and r.student = actor and r.status = 'confirmed' and s.starts_at > observed_at;
        if not found then raise exception 'FORBIDDEN'; end if;
        if exists(select 1 from pilot.listings where reservation = target) then raise exception 'ALREADY_EXISTS'; end if;
        -- Teammates may cover the court fee and the service fee, not pay the owner a profit.
        if amount::bigint * capacity > booking.price::bigint + 500 * capacity then raise exception 'LISTING_PRICE_LIMIT'; end if;
        insert into pilot.listings(reservation, capacity, price, description, approval)
          values (target, capacity, amount, description, accepted) returning id into result_id;
      when 'apply' then
        select l.* into listing_row from pilot.listings l join pilot.reservations r on r.id = l.reservation
          join pilot.slots s on s.id = r.slot where l.id = target and l.status = 'open'
          and r.status = 'confirmed' and r.student <> actor and s.starts_at > observed_at;
        if not found then raise exception 'FORBIDDEN'; end if;
        if exists(select 1 from pilot.applications where listing = target and student = actor)
          then raise exception 'ALREADY_EXISTS'; end if;
        if (select count(*) from pilot.applications where listing = target and status = 'accepted') >= listing_row.capacity
          then raise exception 'LISTING_FULL'; end if;
        -- One place at a time: not a match at the same hour as the student's own booking or another match.
        if exists(
          select 1 from pilot.reservations r2 join pilot.slots s2 on s2.id = r2.slot
          where r2.student = actor and r2.status = 'confirmed' and s2.starts_at = pilot.listing_start(target)
        ) or exists(
          select 1 from pilot.applications a2
          where a2.student = actor and a2.status in ('pending', 'accepted') and pilot.listing_start(a2.listing) = pilot.listing_start(target)
        ) then raise exception 'TIME_CONFLICT'; end if;
        if pilot.balance(actor) < listing_row.price then raise exception 'INSUFFICIENT_BALANCE'; end if;
        insert into pilot.applications(listing, student, price, status)
          values (target, actor, listing_row.price, case when listing_row.approval then 'pending' else 'accepted' end)
          returning id into result_id;
        insert into pilot.ledger(member, kind, reference, amount) values (actor, 'application_hold', result_id, -listing_row.price);
        if not listing_row.approval and (select count(*) from pilot.applications where listing = target and status = 'accepted') >= listing_row.capacity then
          -- The last place went to a direct join: requests still waiting get their holds back now.
          with released as (
            update pilot.applications set status = 'rejected'
            where listing = target and status = 'pending' returning id, student, price
          )
          insert into pilot.ledger(member, kind, reference, amount)
            select student, 'application_release', id, price from released;
        end if;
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
