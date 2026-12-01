-- Isolated FORMA 100% schema. Existing FORMA clients and tables are read-only inputs.
create table public.forma100_settings (
  user_id uuid primary key references public.forma100_baselines on delete cascade,
  settings jsonb not null default '{"goals":{"interim":91,"final":85},"agreements":{"diary":true,"target":true,"vegetables":true,"meals":true,"alcohol":true,"mindful":true,"snacks":true}}',
  updated_at timestamptz not null default now()
);

create table public.forma100_habit_days (
  user_id uuid not null references public.forma100_baselines on delete cascade,
  day date not null,
  observation jsonb not null check (jsonb_typeof(observation) = 'object' and length(observation::text) <= 3500),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

create table public.forma100_targets (
  user_id uuid not null references public.forma100_baselines on delete cascade,
  id uuid not null default gen_random_uuid(),
  checkpoint date not null,
  effective_on date,
  proposed integer not null check (proposed between 1 and 12000),
  approved integer check (approved between 1 and 12000),
  rationale text not null check (length(rationale) between 1 and 1000),
  status text not null default 'pending' check (status in ('pending','accepted','edited','rejected')),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_id, id),
  unique (user_id, checkpoint),
  check ((status in ('accepted','edited')) = (approved is not null and effective_on is not null))
);

create table public.forma100_turns (
  user_id uuid not null references public.forma100_baselines on delete cascade,
  id uuid not null,
  prompt text not null check (length(btrim(prompt)) between 1 and 3000),
  reply text check (length(btrim(reply)) between 1 and 5000),
  status text not null default 'queued' check (status in ('queued','processing','answered','failed')),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  primary key (user_id, id),
  check ((status = 'answered') = (reply is not null))
);

create index forma100_turns_queue on public.forma100_turns (created_at, id)
where status in ('queued','processing');

create table private.forma100_turn_leases (
  user_id uuid not null,
  id uuid not null,
  lease uuid not null,
  expires_at timestamptz not null,
  attempts integer not null default 1,
  primary key (user_id,id),
  foreign key (user_id,id) references public.forma100_turns on delete cascade
);

-- The current FORMA workout schema has no typed block assignment. A producer
-- can attach trusted program metadata to a published plan without changing it.
create table private.forma100_plan_blocks (
  plan_id uuid primary key references public.coach_workout_plans(id) on delete cascade,
  block text not null check (block in ('light','medium','heavy'))
);

create table private.forma100_coach_memory (
  user_id uuid not null references public.forma100_baselines on delete cascade,
  id uuid not null default gen_random_uuid(),
  kind text not null check (kind in ('event','goal','promise','trigger','strategy','recommendation','decision')),
  note text not null check (length(btrim(note)) between 1 and 500),
  event_day date,
  turn_id uuid not null,
  recorded_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id,turn_id) references public.forma100_turns on delete cascade
);
create index forma100_coach_memory_timeline on private.forma100_coach_memory(user_id, kind, event_day, recorded_at desc);

do $policies$
declare name text;
begin
  foreach name in array array['forma100_settings','forma100_habit_days','forma100_targets','forma100_turns'] loop
    execute format('alter table public.%I enable row level security',name);
    execute format('revoke all on public.%I from public,anon,authenticated',name);
    execute format('grant select on public.%I to authenticated',name);
    execute format('grant select,insert,update,delete on public.%I to service_role',name);
    execute format('create policy owner_read on public.%I for select to authenticated using ((select auth.uid())=user_id)',name);
  end loop;
  foreach name in array array['forma100_turn_leases','forma100_plan_blocks','forma100_coach_memory'] loop
    execute format('alter table private.%I enable row level security',name);
    execute format('revoke all on private.%I from public,anon,authenticated',name);
  end loop;
end $policies$;

create function private.forma100_cycle_timeline(p_user uuid, p_today date)
returns jsonb language sql stable set search_path = '' as $$
  with workouts as (
    select s.date, s.created_at, s.id, b.block
    from public.sessions s
    left join public.coach_workout_plans p on p.id=s.coach_plan_id and p.user_id=s.user_id
    left join private.forma100_plan_blocks b on b.plan_id=p.id
    where s.user_id=p_user and s.confirmed is true and s.type='gym' and s.date<=p_today
  ), known as (
    select distinct on(date) date,block
    from workouts where block is not null order by date,created_at desc,id desc
  )
  select jsonb_build_object(
    'days',coalesce((select jsonb_object_agg(date,block) from known),'{}'::jsonb),
    'status',case when (select block from workouts where date<p_today order by date desc,created_at desc,id desc limit 1) is null
      then 'unverified' else 'verified' end
  )
$$;

create function private.forma100_goal(p_user uuid, p_day date)
returns integer language sql stable set search_path = '' as $$
  select coalesce((
    select approved from public.forma100_targets
    where user_id=p_user and status in ('accepted','edited') and effective_on<=p_day
    order by effective_on desc,decided_at desc,id desc limit 1
  ),2400)
$$;

create function public.forma100_state()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  today date := (now() at time zone 'Europe/Moscow')::date;
begin
  if owner_id is null or not exists(select 1 from public.forma100_baselines where user_id=owner_id) then
    raise exception 'FORMA 100%% unavailable' using errcode='42501';
  end if;
  return jsonb_build_object(
    'settings',(select settings from public.forma100_settings where user_id=owner_id),
    'habits',coalesce((select jsonb_object_agg(day,observation) from public.forma100_habit_days where user_id=owner_id),'{}'::jsonb),
    'turns',coalesce((select jsonb_agg(to_jsonb(t)-'user_id' order by t.created_at,t.id)
      from (select * from public.forma100_turns where user_id=owner_id order by created_at desc,id desc limit 50) t),'[]'::jsonb),
    'targets',coalesce((select jsonb_agg(to_jsonb(t)-'user_id' order by t.checkpoint desc)
      from public.forma100_targets t where user_id=owner_id),'[]'::jsonb),
    'kcal',private.forma100_goal(owner_id,today),
    'cycle',private.forma100_cycle_timeline(owner_id,today)
  );
end $$;

create function public.forma100_write(p_action text,p_input jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  start_date date;
  today date := (now() at time zone 'Europe/Moscow')::date;
  selected_day date;
  selected_id uuid;
  decision text;
  next_kcal integer;
  current_target public.forma100_targets;
  settings_patch jsonb;
begin
  select measured_on into start_date from public.forma100_baselines where user_id=owner_id;
  if start_date is null then raise exception 'FORMA 100%% unavailable' using errcode='42501'; end if;
  if p_input is null or jsonb_typeof(p_input)<>'object' or length(p_input::text)>8000 then raise exception 'Invalid input' using errcode='22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('forma100:write:'||owner_id::text,0));
  case p_action
    when 'message' then
      selected_id := (p_input->>'id')::uuid;
      if exists(select 1 from public.forma100_turns where (user_id,id)=(owner_id,selected_id)) then
        if not exists(select 1 from public.forma100_turns where (user_id,id,prompt)=(owner_id,selected_id,btrim(p_input->>'message'))) then
          raise exception 'Message id already used';
        end if;
        return;
      end if;
      if (select count(*) from public.forma100_turns where user_id=owner_id and status in ('queued','processing'))>=5 then
        raise exception 'Too many unanswered messages' using errcode='22023';
      end if;
      insert into public.forma100_turns(user_id,id,prompt) values(owner_id,selected_id,btrim(p_input->>'message'));
    when 'habit' then
      selected_day := (p_input->>'day')::date;
      if selected_day is null or selected_day<start_date or selected_day>today then raise exception 'Invalid day' using errcode='22023'; end if;
      insert into public.forma100_habit_days(user_id,day,observation) values(owner_id,selected_day,p_input->'observation')
      on conflict(user_id,day) do update set observation=excluded.observation,updated_at=now();
    when 'settings' then
      select jsonb_object_agg(key,value) into settings_patch from jsonb_each(p_input) where key in ('goals','agreements');
      if settings_patch is null then raise exception 'Invalid settings' using errcode='22023'; end if;
      insert into public.forma100_settings(user_id) values(owner_id) on conflict do nothing;
      update public.forma100_settings set settings=settings||settings_patch,updated_at=now() where user_id=owner_id;
    when 'target' then
      decision := p_input->>'decision';
      if decision is null or decision not in ('accepted','edited','rejected') then raise exception 'Invalid decision' using errcode='22023'; end if;
      select * into current_target from public.forma100_targets where (user_id,id)=(owner_id,(p_input->>'id')::uuid) for update;
      if not found then raise exception 'Target not found' using errcode='22023'; end if;
      next_kcal := case decision when 'edited' then (p_input->>'kcal')::integer when 'accepted' then current_target.proposed end;
      if current_target.status=decision and current_target.approved is not distinct from next_kcal then return; end if;
      if current_target.status<>'pending' then raise exception 'Target already decided' using errcode='22023'; end if;
      update public.forma100_targets
      set status=decision,approved=next_kcal,decided_at=now(),effective_on=case when decision<>'rejected' then today end
      where (user_id,id)=(owner_id,current_target.id);
    else raise exception 'Unknown action' using errcode='22023';
  end case;
end $$;

create function private.forma100_claim_turn(p_user uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  turn public.forma100_turns;
  token uuid := gen_random_uuid();
  today date := (now() at time zone 'Europe/Moscow')::date;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('forma100:chat:'||p_user::text,0));
  update public.forma100_turns t set status='failed'
  from private.forma100_turn_leases l
  where (l.user_id,l.id)=(t.user_id,t.id) and t.user_id=p_user and t.status='processing'
    and l.expires_at<=now() and l.attempts>=3;
  select t.* into turn from public.forma100_turns t where t.user_id=p_user and t.status in ('queued','processing')
  order by t.created_at,t.id limit 1 for update;
  if not found then return null; end if;
  if exists(select 1 from private.forma100_turn_leases where (user_id,id)=(p_user,turn.id) and expires_at>now()) then return null; end if;
  insert into private.forma100_turn_leases(user_id,id,lease,expires_at) values(p_user,turn.id,token,now()+interval '15 minutes')
  on conflict(user_id,id) do update set lease=excluded.lease,expires_at=excluded.expires_at,attempts=forma100_turn_leases.attempts+1;
  update public.forma100_turns set status='processing' where (user_id,id)=(p_user,turn.id);
  return jsonb_build_object(
    'id',turn.id,'lease',token,'prompt',turn.prompt,'today',today,
    'kcal',private.forma100_goal(p_user,today),'cycle',private.forma100_cycle_timeline(p_user,today),
    'settings',(select settings from public.forma100_settings where user_id=p_user),
    'baseline',(select to_jsonb(b)-'user_id' from public.forma100_baselines b where user_id=p_user),
    'previous',(select jsonb_agg(jsonb_build_object('date',t.created_at,'prompt',t.prompt,'reply',t.reply) order by t.created_at,t.id)
      from (select * from public.forma100_turns where user_id=p_user and status='answered' order by created_at desc,id desc limit 12) t),
    'habits',(select jsonb_object_agg(day,observation) from public.forma100_habit_days where user_id=p_user and day>=today-28),
    'memory',(select jsonb_agg(to_jsonb(m)-'user_id'-'id'-'turn_id') from
      (select * from private.forma100_coach_memory where user_id=p_user
       order by coalesce(event_day>=today-2,false) desc,recorded_at desc limit 50) m),
    'reports',(select jsonb_agg(to_jsonb(r)-'user_id' order by report_day) from
      (select * from public.forma100_daily_reports where user_id=p_user order by report_day desc limit 3) r)
  );
end $$;

create function private.forma100_finish_turn(p_user uuid,p_id uuid,p_lease uuid,p_reply text,p_memory jsonb)
returns boolean language plpgsql set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('forma100:chat:'||p_user::text,0));
  if not exists(select 1 from private.forma100_turn_leases where (user_id,id,lease)=(p_user,p_id,p_lease) and expires_at>now()) then return false; end if;
  if jsonb_typeof(p_memory) is distinct from 'array' or jsonb_array_length(p_memory)>10 then raise exception 'Invalid memory'; end if;
  update public.forma100_turns set reply=btrim(p_reply),status='answered',answered_at=now()
  where (user_id,id,status)=(p_user,p_id,'processing');
  if not found then return false; end if;
  insert into private.forma100_coach_memory(user_id,turn_id,kind,note,event_day)
  select p_user,p_id,x.kind,btrim(x.note),x.event_day
  from jsonb_to_recordset(p_memory) as x(kind text,note text,event_day date);
  delete from private.forma100_turn_leases where (user_id,id)=(p_user,p_id);
  return true;
end $$;

revoke all on function public.forma100_state(),public.forma100_write(text,jsonb) from public,anon,authenticated;
grant execute on function public.forma100_state(),public.forma100_write(text,jsonb) to authenticated;
revoke all on function private.forma100_goal(uuid,date),private.forma100_cycle_timeline(uuid,date),
  private.forma100_claim_turn(uuid),private.forma100_finish_turn(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
