create function public.pilot_update_display_name(display_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  cleaned text := btrim(regexp_replace(display_name, '[[:space:]]+', ' ', 'g'));
begin
  if actor is null then raise exception 'FORBIDDEN'; end if;
  if cleaned is null or char_length(cleaned) not between 2 and 60 or cleaned ~ '[[:cntrl:]]' then
    raise exception 'INVALID_DISPLAY_NAME';
  end if;
  update pilot.profiles set name = cleaned where id = actor;
  if not found then raise exception 'FORBIDDEN'; end if;
  return cleaned;
end;
$$;

create table pilot.offer_engagement (
  campaign uuid not null references pilot.campus_campaigns(id),
  student uuid not null references pilot.profiles(id),
  action text not null check (action in ('view', 'map')),
  primary key (campaign, student, action)
);
alter table pilot.offer_engagement enable row level security;

create function public.campus_offer_engagement(offer_id uuid, event_type text) returns void
language sql security definer set search_path = '' as $$
  insert into pilot.offer_engagement (campaign, student, action)
  select c.id, p.id, event_type
  from pilot.campus_campaigns c
  join pilot.partner_businesses b on b.id = c.business and b.active
  join pilot.profiles p on p.id = auth.uid() and p.role = 'student'
  where c.id = offer_id and c.published and c.starts_at <= now() and c.ends_at > now()
    and event_type in ('view', 'map')
  on conflict do nothing;
$$;

create function public.campus_offer_report(business_id uuid) returns jsonb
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
      'views', e.views, 'map_visits', e.map_visits,
      'redemptions', r.redemptions, 'verified_redemption', c.verified_redemption
    ) order by c.ends_at desc, c.id), '[]'::jsonb)
    from pilot.campus_campaigns c
    cross join lateral (
      select count(*) filter (where action = 'view') as views, count(*) filter (where action = 'map') as map_visits
      from pilot.offer_engagement where campaign = c.id
    ) e
    cross join lateral (
      select count(*) as redemptions from pilot.offer_redemptions where campaign = c.id and redeemed_at is not null
    ) r
    where c.business = business_id
  );
end;
$$;

-- Keep each event and approval attributed to the business that earned it.
create function pilot.keep_engaged_campaign_business() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.business is distinct from old.business and (
    exists (select 1 from pilot.offer_engagement where campaign = old.id)
    or exists (select 1 from pilot.offer_redemptions where campaign = old.id)
    or exists (select 1 from pilot.campaign_placements where campaign = old.id)
  ) then raise exception 'CAMPAIGN_BUSINESS_LOCKED'; end if;
  return new;
end;
$$;
create trigger keep_engaged_campaign_business before update of business on pilot.campus_campaigns
  for each row execute function pilot.keep_engaged_campaign_business();

revoke all on function public.pilot_update_display_name(text), public.campus_offer_engagement(uuid,text),
  public.campus_offer_report(uuid) from public, anon, authenticated;
grant execute on function public.pilot_update_display_name(text), public.campus_offer_engagement(uuid,text),
  public.campus_offer_report(uuid) to authenticated;
