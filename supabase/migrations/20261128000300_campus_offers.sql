create table pilot.offer_operators (
  member uuid primary key references pilot.profiles(id)
);

create table pilot.partner_businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  category text not null check (category in ('food', 'study', 'sports', 'other')),
  address text not null check (char_length(btrim(address)) between 1 and 240),
  longitude double precision not null check (longitude between 34.506 and 34.552),
  latitude double precision not null check (latitude between 36.770 and 36.802),
  active boolean not null default true
);

create table pilot.campus_campaigns (
  id uuid primary key default gen_random_uuid(),
  business uuid not null references pilot.partner_businesses,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text not null check (char_length(btrim(description)) between 1 and 400),
  terms text not null check (char_length(btrim(terms)) between 1 and 800),
  code text check (char_length(btrim(code)) between 1 and 40),
  starts_at timestamptz not null check (isfinite(starts_at)),
  ends_at timestamptz not null check (isfinite(ends_at)),
  published boolean not null default false,
  check (starts_at < ends_at)
);
create index campus_campaigns_business on pilot.campus_campaigns(business);

create table pilot.campaign_placements (
  id uuid primary key default gen_random_uuid(),
  campaign uuid not null references pilot.campus_campaigns,
  starts_at timestamptz not null check (isfinite(starts_at)),
  ends_at timestamptz not null check (isfinite(ends_at)),
  amount integer not null check (amount between 1 and 100000000),
  payment_reference text not null unique check (char_length(btrim(payment_reference)) between 1 and 120),
  confirmed_at timestamptz not null default now(),
  confirmed_by uuid references pilot.profiles,
  cancelled_at timestamptz,
  check (starts_at < ends_at)
);
create index campaign_placements_campaign on pilot.campaign_placements(campaign);

alter table pilot.offer_operators enable row level security;
alter table pilot.partner_businesses enable row level security;
alter table pilot.campus_campaigns enable row level security;
alter table pilot.campaign_placements enable row level security;

create function pilot.can_manage_offers() returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from pilot.offer_operators o
    join pilot.profiles p on p.id = o.member
    where o.member = auth.uid() and p.role = 'staff'
  );
$$;

create function public.campus_offers() returns jsonb
language sql security definer stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(visible) order by visible.sponsored_until desc nulls last, visible.ends_at, visible.id), '[]'::jsonb)
  from (
    select c.id, c.title, c.description, c.terms, c.code, c.starts_at, c.ends_at,
      b.id as business_id, b.name as business_name, b.category, b.address, b.longitude, b.latitude,
      (select max(least(p.ends_at, c.ends_at)) from pilot.campaign_placements p
       where p.campaign = c.id and p.cancelled_at is null and p.confirmed_at <= now()
         and p.starts_at <= now() and p.ends_at > now()) as sponsored_until
    from pilot.campus_campaigns c
    join pilot.partner_businesses b on b.id = c.business
    where c.published and b.active and c.starts_at <= now() and c.ends_at > now()
  ) visible;
$$;

create function public.campus_partners() returns jsonb
language sql security definer stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(b) - 'active' order by b.name, b.id), '[]'::jsonb)
  from pilot.partner_businesses b where b.active;
$$;

create function public.campus_offers_admin() returns jsonb
language plpgsql security definer stable set search_path = '' as $$
begin
  if not pilot.can_manage_offers() then raise exception 'FORBIDDEN'; end if;
  return jsonb_build_object(
    'businesses', (select coalesce(jsonb_agg(to_jsonb(b) order by b.name), '[]'::jsonb) from pilot.partner_businesses b),
    'campaigns', (select coalesce(jsonb_agg(to_jsonb(c) order by c.ends_at desc), '[]'::jsonb) from pilot.campus_campaigns c),
    'placements', (select coalesce(jsonb_agg(to_jsonb(p) - 'confirmed_by' order by p.confirmed_at desc), '[]'::jsonb) from pilot.campaign_placements p)
  );
end;
$$;

create function public.campus_offer_action(operation text, payload jsonb) returns uuid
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
    if not found or placement_start < campaign_row.starts_at or placement_end > campaign_row.ends_at or placement_end <= now() then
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

revoke all on function public.campus_offers(), public.campus_partners(), public.campus_offers_admin(), public.campus_offer_action(text, jsonb) from public, anon, authenticated;
grant execute on function public.campus_offers(), public.campus_partners() to anon, authenticated;
grant execute on function public.campus_offers_admin(), public.campus_offer_action(text, jsonb) to authenticated;
