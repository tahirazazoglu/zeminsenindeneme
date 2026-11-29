alter table pilot.campus_campaigns
  add column verified_redemption boolean not null default false;

create table pilot.business_cashiers (
  business uuid not null references pilot.partner_businesses(id),
  member uuid not null references pilot.profiles(id),
  primary key (business, member)
);

create table pilot.offer_redemptions (
  campaign uuid not null references pilot.campus_campaigns(id),
  student uuid not null references pilot.profiles(id),
  code text not null unique,
  expires_at timestamptz not null,
  redeemed_at timestamptz,
  redeemed_by uuid references pilot.profiles(id),
  primary key (campaign, student),
  check ((redeemed_at is null) = (redeemed_by is null))
);
alter table pilot.business_cashiers enable row level security;
alter table pilot.offer_redemptions enable row level security;

create or replace function public.campus_offers() returns jsonb
language sql security definer stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(visible) order by visible.sponsored_until desc nulls last, visible.ends_at, visible.id), '[]'::jsonb)
  from (
    select c.id, c.title, c.description, c.terms,
      case when not c.verified_redemption then c.code end as code,
      c.verified_redemption, c.starts_at, c.ends_at,
      b.id as business_id, b.name as business_name, b.category, b.address, b.longitude, b.latitude,
      (select max(least(p.ends_at, c.ends_at)) from pilot.campaign_placements p
       where p.campaign = c.id and p.cancelled_at is null and p.confirmed_at <= now()
         and p.starts_at <= now() and p.ends_at > now()) as sponsored_until
    from pilot.campus_campaigns c
    join pilot.partner_businesses b on b.id = c.business
    where c.published and b.active and c.starts_at <= now() and c.ends_at > now()
  ) visible;
$$;

create function public.campus_offer_code(offer_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  offer_end timestamptz;
  current_code pilot.offer_redemptions%rowtype;
begin
  if not exists (select 1 from pilot.profiles where id = actor and role = 'student') then
    raise exception 'FORBIDDEN';
  end if;
  select c.ends_at into offer_end from pilot.campus_campaigns c
  join pilot.partner_businesses b on b.id = c.business
  where c.id = offer_id and c.verified_redemption and c.published
    and b.active and c.starts_at <= now() and c.ends_at > now();
  if not found then raise exception 'OFFER_UNAVAILABLE'; end if;

  insert into pilot.offer_redemptions as r (campaign, student, code, expires_at)
  values (offer_id, actor, upper(left(replace(gen_random_uuid()::text, '-', ''), 12)),
    least(offer_end, now() + interval '10 minutes'))
  on conflict (campaign, student) do update set
    code = case when r.redeemed_at is null and r.expires_at <= now() then excluded.code else r.code end,
    expires_at = case when r.redeemed_at is null and r.expires_at <= now() then excluded.expires_at else least(r.expires_at, offer_end) end
  returning * into current_code;

  return jsonb_build_object(
    'code', case when current_code.redeemed_at is null then current_code.code end,
    'expires_at', current_code.expires_at, 'redeemed_at', current_code.redeemed_at
  );
end;
$$;

create function public.campus_cashier_businesses() returns jsonb
language sql security definer stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name), '[]'::jsonb)
  from pilot.business_cashiers a join pilot.partner_businesses b on b.id = a.business
  join pilot.profiles p on p.id = a.member
  where a.member = auth.uid() and p.role = 'staff' and b.active;
$$;

create function public.campus_offer_redeem(business_id uuid, offer_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  normalized_code text := upper(regexp_replace(offer_code, '[[:space:]-]+', '', 'g'));
  redemption pilot.offer_redemptions%rowtype;
  campaign_title text;
  received_at timestamptz;
begin
  if not exists (
    select 1 from pilot.business_cashiers a join pilot.profiles p on p.id = a.member
    join pilot.partner_businesses b on b.id = a.business
    where a.member = actor and p.role = 'staff' and a.business = business_id and b.active
  ) then raise exception 'FORBIDDEN'; end if;
  if normalized_code is null or normalized_code !~ '^[0-9A-F]{12}$' then raise exception 'INVALID_CODE'; end if;

  select r.* into redemption from pilot.offer_redemptions r
  join pilot.campus_campaigns c on c.id = r.campaign
  where r.code = normalized_code and c.business = business_id
  for update of r;
  if not found then raise exception 'INVALID_CODE'; end if;
  if redemption.redeemed_at is not null then raise exception 'CODE_USED'; end if;

  received_at := clock_timestamp();
  select title into campaign_title from pilot.campus_campaigns
  where id = redemption.campaign and business = business_id and verified_redemption
    and published and starts_at <= received_at and ends_at > received_at;
  if not found or redemption.expires_at <= received_at then raise exception 'CODE_EXPIRED'; end if;

  update pilot.offer_redemptions set redeemed_at = received_at, redeemed_by = actor
  where campaign = redemption.campaign and student = redemption.student;
  return jsonb_build_object('title', campaign_title, 'redeemed_at', received_at);
end;
$$;

create function public.campus_offer_verification(offer_id uuid, enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not pilot.can_manage_offers() then raise exception 'FORBIDDEN'; end if;
  update pilot.campus_campaigns
  set verified_redemption = enabled
  where id = offer_id;
  if not found then raise exception 'NOT_FOUND'; end if;
end;
$$;

revoke all on function public.campus_offer_code(uuid), public.campus_cashier_businesses(),
  public.campus_offer_redeem(uuid,text), public.campus_offer_verification(uuid,boolean) from public, anon, authenticated;
grant execute on function public.campus_offer_code(uuid), public.campus_cashier_businesses(),
  public.campus_offer_redeem(uuid,text), public.campus_offer_verification(uuid,boolean) to authenticated;
