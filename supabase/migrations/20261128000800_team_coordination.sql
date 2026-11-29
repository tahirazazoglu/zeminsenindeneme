create table pilot.team_messages (
  id bigint generated always as identity primary key,
  application uuid not null references pilot.applications(id),
  sender uuid not null references pilot.profiles(id),
  request_id uuid not null,
  template text not null check (template in ('meet_at', 'arrive_at', 'see_you', 'at_entrance')),
  proposed_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  unique (sender, request_id),
  check ((template in ('meet_at', 'arrive_at')) = (proposed_at is not null))
);
create index team_messages_application on pilot.team_messages(application, id desc);

create table pilot.team_message_reads (
  application uuid not null references pilot.applications(id),
  member uuid not null references pilot.profiles(id),
  through_id bigint not null,
  primary key (application, member)
);

alter table pilot.team_messages enable row level security;
alter table pilot.team_message_reads enable row level security;

create function pilot.team_contacts(actor uuid)
returns table (
  application uuid, other_name text, facility_name text, starts_at timestamptz, writable boolean
)
language sql stable set search_path = '' as $$
  select a.id, p.name, f.name, s.starts_at,
    a.status in ('pending', 'accepted') and l.status = 'open'
      and r.status = 'confirmed' and s.starts_at > now()
  from pilot.applications a
  join pilot.listings l on l.id = a.listing
  join pilot.reservations r on r.id = l.reservation
  join pilot.slots s on s.id = r.slot
  join pilot.facilities f on f.id = s.facility
  join pilot.profiles p on p.id = case when a.student = actor then r.student else a.student end
  join pilot.profiles viewer on viewer.id = actor and viewer.role = 'student'
  where actor in (a.student, r.student)
$$;

create function public.pilot_team_inbox() returns jsonb
language sql security definer stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(items) order by items.last_at desc, items.application), '[]'::jsonb)
  from (
    select c.*, last_message.created_at as last_at, last_message.template as last_template,
      last_message.proposed_at as last_proposed_at, last_message.sender = auth.uid() as last_mine,
      (
        select count(*) from pilot.team_messages m
        where m.application = c.application and m.sender <> auth.uid() and m.id > coalesce(r.through_id, 0)
      ) as unread
    from pilot.team_contacts(auth.uid()) c
    join lateral (
      select m.* from pilot.team_messages m where m.application = c.application order by m.id desc limit 1
    ) last_message on true
    left join pilot.team_message_reads r on r.application = c.application and r.member = auth.uid()
  ) items
$$;

create function public.pilot_read_team_thread(application_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  contact record;
  checkpoint bigint;
  thread_messages jsonb;
begin
  select * into contact from pilot.team_contacts(actor) where application = application_id;
  if not found then raise exception 'FORBIDDEN'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id, 'template', m.template, 'proposed_at', m.proposed_at,
    'created_at', m.created_at, 'mine', m.sender = actor
  ) order by m.id), '[]'::jsonb), max(m.id)
  into thread_messages, checkpoint
  from (
    select * from pilot.team_messages where application = application_id order by id desc limit 60
  ) m;

  if checkpoint is not null then
    insert into pilot.team_message_reads as seen(application, member, through_id) values (application_id, actor, checkpoint)
    on conflict (application, member) do update set through_id = greatest(seen.through_id, excluded.through_id);
  end if;

  return to_jsonb(contact) || jsonb_build_object('messages', thread_messages);
end;
$$;

create function public.pilot_send_team_message(
  application_id uuid, message_template text, proposed_time timestamptz, request_id uuid
) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  contact record;
  previous pilot.team_messages%rowtype;
  message_id bigint;
  current_time_at_send timestamptz;
begin
  if request_id is null then raise exception 'INVALID_INPUT'; end if;
  if not exists (select 1 from pilot.team_contacts(actor) where application = application_id) then
    raise exception 'FORBIDDEN';
  end if;
  -- Serialize proposals with other messages and application status updates.
  perform 1 from pilot.applications where id = application_id for update;
  select * into contact from pilot.team_contacts(actor) where application = application_id;
  if not found then raise exception 'FORBIDDEN'; end if;

  select * into previous from pilot.team_messages m where m.sender = actor and m.request_id = $4;
  if found then
    if previous.application <> application_id or previous.template is distinct from message_template
       or previous.proposed_at is distinct from proposed_time then raise exception 'REQUEST_REUSED'; end if;
    return previous.id;
  end if;

  current_time_at_send := clock_timestamp();
  if not contact.writable or contact.starts_at <= current_time_at_send then raise exception 'THREAD_CLOSED'; end if;
  if message_template not in ('meet_at', 'arrive_at', 'see_you', 'at_entrance') or message_template is null
     or (message_template in ('meet_at', 'arrive_at')) <> (proposed_time is not null) then
    raise exception 'INVALID_INPUT';
  end if;
  if proposed_time is not null and (
    not isfinite(proposed_time) or proposed_time <= current_time_at_send or proposed_time > contact.starts_at
    or proposed_time < contact.starts_at - interval '2 hours'
    or mod(extract(epoch from (contact.starts_at - proposed_time)), 900) <> 0
  ) then raise exception 'INVALID_MEETING_TIME'; end if;

  if (select count(*) from pilot.team_messages m where m.application = application_id) >= 60 then
    raise exception 'THREAD_LIMIT';
  end if;
  if (select count(*) from pilot.team_messages m where m.application = application_id and m.sender = actor
      and m.created_at > current_time_at_send - interval '1 minute') >= 6 then
    raise exception 'MESSAGE_RATE_LIMIT';
  end if;

  insert into pilot.team_messages(application, sender, request_id, template, proposed_at)
  values (application_id, actor, $4, message_template, proposed_time)
  returning id into message_id;
  return message_id;
end;
$$;

revoke all on function public.pilot_team_inbox(), public.pilot_read_team_thread(uuid),
  public.pilot_send_team_message(uuid,text,timestamptz,uuid) from public, anon, authenticated;
grant execute on function public.pilot_team_inbox(), public.pilot_read_team_thread(uuid),
  public.pilot_send_team_message(uuid,text,timestamptz,uuid) to authenticated;
