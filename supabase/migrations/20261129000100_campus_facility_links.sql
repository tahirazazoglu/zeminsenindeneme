alter table pilot.facilities
  add column campus_map_key text unique
    check (campus_map_key in ('stadium', 'vadi-football', 'vadi-tennis', 'indoor-pool',
      'south-basketball', 'south-tennis', 'north-basketball'));

create function public.pilot_campus_bookable() returns jsonb
language sql security definer stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('facility_id', id, 'map_key', campus_map_key)
    order by campus_map_key), '[]'::jsonb)
  from pilot.facilities where campus_map_key is not null;
$$;

revoke all on function public.pilot_campus_bookable() from public, anon, authenticated;
grant execute on function public.pilot_campus_bookable() to anon, authenticated;
