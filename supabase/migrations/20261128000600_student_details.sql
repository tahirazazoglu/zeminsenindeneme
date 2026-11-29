create table pilot.student_details (
  member uuid primary key references pilot.profiles(id),
  faculty text check (char_length(faculty) between 1 and 80),
  department text check (char_length(department) between 1 and 80),
  study_year text check (study_year in ('prep', '1', '2', '3', '4', '5', '6', 'graduate')),
  sports text[] not null default '{}',
  check (cardinality(sports) <= 5 and array_position(sports, null) is null and
    sports <@ array['football', 'basketball', 'tennis', 'running', 'swimming']::text[])
);
alter table pilot.student_details enable row level security;

create function public.pilot_student_details() returns jsonb
language sql security definer stable set search_path = '' as $$
  select jsonb_build_object('faculty', d.faculty, 'department', d.department,
    'study_year', d.study_year, 'sports', coalesce(d.sports, '{}'::text[]))
  from pilot.profiles p left join pilot.student_details d on d.member = p.id
  where p.id = auth.uid() and p.role = 'student';
$$;

create function public.pilot_save_student_details(display_name text, details jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  updated_name text;
  faculty_name text := nullif(btrim(regexp_replace(details->>'faculty', '[[:space:]]+', ' ', 'g')), '');
  department_name text := nullif(btrim(regexp_replace(details->>'department', '[[:space:]]+', ' ', 'g')), '');
  study_level text := nullif(details->>'study_year', '');
  sports_list text[];
begin
  if not exists (select 1 from pilot.profiles where id = actor and role = 'student') then
    raise exception 'FORBIDDEN';
  end if;
  if jsonb_typeof(details) is distinct from 'object'
     or jsonb_typeof(details->'sports') is distinct from 'array'
     or char_length(faculty_name) > 80 or char_length(department_name) > 80
     or faculty_name ~ '[[:cntrl:]]' or department_name ~ '[[:cntrl:]]'
     or study_level not in ('prep', '1', '2', '3', '4', '5', '6', 'graduate') then
    raise exception 'INVALID_STUDENT_DETAILS';
  end if;
  select coalesce(array_agg(distinct sport order by sport), '{}'::text[]) into sports_list
  from jsonb_array_elements_text(details->'sports') as items(sport);
  if array_position(sports_list, null) is not null
     or not sports_list <@ array['football', 'basketball', 'tennis', 'running', 'swimming']::text[] then
    raise exception 'INVALID_STUDENT_DETAILS';
  end if;

  updated_name := public.pilot_update_display_name(display_name);
  insert into pilot.student_details (member, faculty, department, study_year, sports)
  values (actor, faculty_name, department_name, study_level, sports_list)
  on conflict (member) do update set faculty = excluded.faculty, department = excluded.department,
    study_year = excluded.study_year, sports = excluded.sports;

  return jsonb_build_object('name', updated_name, 'faculty', faculty_name, 'department', department_name,
    'study_year', study_level, 'sports', sports_list);
end;
$$;

revoke all on function public.pilot_student_details(), public.pilot_save_student_details(text, jsonb)
  from public, anon, authenticated;
grant execute on function public.pilot_student_details(), public.pilot_save_student_details(text, jsonb)
  to authenticated;
