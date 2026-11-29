create table pilot.saved_campus_offers (
  student uuid not null references pilot.profiles(id) on delete cascade,
  campaign uuid not null references pilot.campus_campaigns(id) on delete cascade,
  primary key (student, campaign)
);
alter table pilot.saved_campus_offers enable row level security;

alter table pilot.offer_engagement drop constraint offer_engagement_action_check;
alter table pilot.offer_engagement add check (action in ('view', 'map', 'save'));

create function public.campus_saved_offers() returns jsonb
language sql security definer stable set search_path = '' as $$
  select coalesce(jsonb_agg(s.campaign order by s.campaign), '[]'::jsonb)
  from pilot.saved_campus_offers s
  join pilot.profiles p on p.id = s.student and p.role = 'student'
  where s.student = auth.uid();
$$;

create function public.campus_set_offer_saved(offer_id uuid, saved boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if not exists (select 1 from pilot.profiles where id = actor and role = 'student') then
    raise exception 'FORBIDDEN';
  end if;
  if offer_id is null or saved is null then raise exception 'INVALID_INPUT'; end if;

  if saved then
    perform 1 from pilot.campus_campaigns c join pilot.partner_businesses b on b.id = c.business
    where c.id = offer_id and c.published and b.active and c.starts_at <= now() and c.ends_at > now()
    for share of c, b;
    if not found then raise exception 'OFFER_UNAVAILABLE'; end if;
    insert into pilot.saved_campus_offers(student, campaign) values (actor, offer_id) on conflict do nothing;
    insert into pilot.offer_engagement(campaign, student, action) values (offer_id, actor, 'save') on conflict do nothing;
  else
    delete from pilot.saved_campus_offers where student = actor and campaign = offer_id;
  end if;
  return saved;
end;
$$;

revoke all on function public.campus_saved_offers(), public.campus_set_offer_saved(uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.campus_saved_offers(), public.campus_set_offer_saved(uuid, boolean)
  to authenticated;

create or replace function public.campus_offer_report(business_id uuid) returns jsonb
language plpgsql security definer stable set search_path = '' as $$
begin
  if not (
    pilot.can_manage_offers() or exists (
      select 1 from pilot.business_cashiers a
      join pilot.profiles p on p.id = a.member and p.role = 'staff'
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
