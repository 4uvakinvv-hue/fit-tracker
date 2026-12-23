-- FORMA technical stabilisation (staging only).
-- Additive RPCs, live row-level security stays enabled; explicitly grant only authenticated.
-- Requires the current production schema including coach/series/feed functions.
-- Do not apply to production until the owner approves release and isolated tests pass.
begin;

alter table public.sessions add column if not exists client_saved_at timestamptz;
comment on column public.sessions.client_saved_at is 'Client queue save time (not trusted for security); created_at remains server receipt time.';

-- Keep the existing scoring algorithm (sport, series, GPS bonus, inactivity, hookah),
-- but calculate only the requested member. In READ COMMITTED, locking their profile
-- before calculation ensures the next concurrent writer sees the committed preceding state.
create or replace function public.recalculate_user_points(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_start date := public.forma_season_start(current_date);
  v_points integer;
begin
  perform 1 from public.profiles where id=p_user_id for update;
  if not found then return; end if;
  select (public.forma_user_sport_points(p_user_id,v_start,current_date)
    - 2*(select count(*)::int from public.hookah_events h
        where h.user_id=p_user_id and h.event_date between v_start and current_date and coalesce(h.is_bonus,false)=false))::int
  into v_points;
  update public.profiles set points=coalesce(v_points,0),updated_at=now()
    where id=p_user_id and points is distinct from coalesce(v_points,0);
end
$$;
revoke all on function public.recalculate_user_points(uuid) from public,anon,authenticated;
grant execute on function public.recalculate_user_points(uuid) to service_role;

-- A private dirty set per transaction + user. INSERT ... ON CONFLICT can fire
-- both INSERT and UPDATE statement triggers: deduplicate across both and across
-- multiple statements. A deferred constraint trigger runs once per user at COMMIT.
create schema if not exists private;
create table if not exists private.forma_step_recalc_pending (
  txn bigint not null,
  user_id uuid not null,
  primary key (txn,user_id)
);
alter table private.forma_step_recalc_pending enable row level security;
revoke all on table private.forma_step_recalc_pending from public,anon,authenticated,service_role;

create or replace function private.forma_step_recalc_after_commit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.recalculate_user_points(new.user_id);
  delete from private.forma_step_recalc_pending where txn=new.txn and user_id=new.user_id;
  return new;
end
$$;
revoke all on function private.forma_step_recalc_after_commit() from public,anon,authenticated,service_role;
drop trigger if exists forma_step_recalc_once on private.forma_step_recalc_pending;
create constraint trigger forma_step_recalc_once
  after insert on private.forma_step_recalc_pending deferrable initially deferred
  for each row execute function private.forma_step_recalc_after_commit();

create or replace function private.forma_daily_steps_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='INSERT' then
    insert into private.forma_step_recalc_pending(txn,user_id)
      select distinct txid_current(),user_id from new_rows order by user_id on conflict do nothing;
  elsif tg_op='DELETE' then
    insert into private.forma_step_recalc_pending(txn,user_id)
      select distinct txid_current(),user_id from old_rows order by user_id on conflict do nothing;
  elsif tg_op='UPDATE' then
    insert into private.forma_step_recalc_pending(txn,user_id)
      select distinct txid_current(),coalesce(n.user_id,o.user_id) as user_id
      from new_rows n full join old_rows o using(user_id,date)
      where n.user_id is null or o.user_id is null or n.steps is distinct from o.steps or n.source is distinct from o.source
      order by user_id on conflict do nothing;
  end if;
  return null;
end
$$;
revoke all on function private.forma_daily_steps_changed() from public,anon,authenticated,service_role;
drop trigger if exists daily_steps_points_after_change on public.daily_steps;
drop trigger if exists forma_daily_steps_inserted on public.daily_steps;
drop trigger if exists forma_daily_steps_updated on public.daily_steps;
drop trigger if exists forma_daily_steps_deleted on public.daily_steps;
create trigger forma_daily_steps_inserted after insert on public.daily_steps
  referencing new table as new_rows for each statement execute function private.forma_daily_steps_changed();
create trigger forma_daily_steps_updated after update on public.daily_steps
  referencing old table as old_rows new table as new_rows for each statement execute function private.forma_daily_steps_changed();
create trigger forma_daily_steps_deleted after delete on public.daily_steps
  referencing old table as old_rows for each statement execute function private.forma_daily_steps_changed();

-- Retain manual-verified corrections and Health Connect over automatic sensor data.
-- Same-source older snapshots cannot replace newer data; a newer credible lower
-- value is permitted. Legacy REST upserts preserve timestamp on true no-op.
create or replace function private.forma_step_preferred(p_old text,p_old_at timestamptz,p_new text,p_new_at timestamptz)
returns boolean language sql immutable security invoker set search_path = '' as $$
  select case
    when p_new in ('health_connect','android_step_counter') and p_old='manual_verified' then false
    when p_new='android_step_counter' and p_old='health_connect' then false
    when p_new=p_old and p_new in ('health_connect','android_step_counter') and p_new_at<p_old_at then false
    else true end;
$$;
revoke all on function private.forma_step_preferred(text,timestamptz,text,timestamptz) from public,anon;
grant execute on function private.forma_step_preferred(text,timestamptz,text,timestamptz) to authenticated,service_role;
create or replace function private.forma_preserve_step_snapshot()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if old.user_id=new.user_id and old.date=new.date then
    if not private.forma_step_preferred(old.source,old.updated_at,new.source,new.updated_at) then
      new.steps:=old.steps; new.source:=old.source; new.updated_at:=old.updated_at;
    elsif new.steps=old.steps and new.source=old.source then
      new.updated_at:=old.updated_at;
    end if;
  end if;
  return new;
end
$$;
revoke all on function private.forma_preserve_step_snapshot() from public,anon,authenticated,service_role;
drop trigger if exists forma_daily_steps_preserve_snapshot on public.daily_steps;
create trigger forma_daily_steps_preserve_snapshot before update on public.daily_steps
  for each row execute function private.forma_preserve_step_snapshot();

create or replace function public.forma_sync_daily_steps(p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_count int;
begin
  if v_uid is null then raise insufficient_privilege; end if;
  if p_rows is null or jsonb_typeof(p_rows)<>'array' then raise exception 'step rows must be an array' using errcode='22023'; end if;
  if jsonb_array_length(p_rows)>400 then raise exception 'step batch exceeds 400' using errcode='22023'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_rows) r(user_id uuid,date date,steps integer,source text,updated_at timestamptz)
    where (r.user_id is not null and r.user_id<>v_uid) or r.date is null or r.steps is null or r.steps<0
      or r.date>current_date+1 or r.source is null or r.source not in ('health_connect','android_step_counter')
      or r.updated_at is null
  ) then raise exception 'invalid step rows' using errcode='22023'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_rows) r(date date) group by r.date having count(*)>1
  ) then raise exception 'duplicate step date' using errcode='22023'; end if;
  insert into public.daily_steps as d(user_id,date,steps,source,updated_at)
    select v_uid,r.date,r.steps,r.source,least(r.updated_at,now())
    from jsonb_to_recordset(p_rows) r(date date,steps integer,source text,updated_at timestamptz)
    order by r.date
  on conflict(user_id,date) do update set steps=excluded.steps,source=excluded.source,updated_at=excluded.updated_at
    where (d.steps is distinct from excluded.steps or d.source is distinct from excluded.source)
      and private.forma_step_preferred(d.source,d.updated_at,excluded.source,excluded.updated_at);
  get diagnostics v_count = row_count;
  return jsonb_build_object('changed',v_count,'rows',coalesce((
    select jsonb_agg(jsonb_build_object('date',d.date,'steps',d.steps,'source',d.source,'updated_at',d.updated_at) order by d.date)
    from public.daily_steps d join jsonb_to_recordset(p_rows) r(date date) on r.date=d.date where d.user_id=v_uid
  ),'[]'::jsonb));
end
$$;
revoke all on function public.forma_sync_daily_steps(jsonb) from public,anon;
grant execute on function public.forma_sync_daily_steps(jsonb) to authenticated;

-- Respect the same RLS and field selection as the previous independent reads.
-- First read retains full history, including route data and dynamic numbering.
-- Stable content revision avoids re-transferring unchanged history, including deletions/edits.
create or replace function public.forma_sync_core(p_since date,p_sessions_revision text default null)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_sessions jsonb;
  v_revision text;
begin
  if v_uid is null then raise insufficient_privilege; end if;
  if p_since is null then raise exception 'p_since required' using errcode='22023'; end if;
  select coalesce(jsonb_agg(to_jsonb(s) order by s.date,s.created_at,s.id),'[]'::jsonb) into v_sessions from public.sessions s where s.user_id=v_uid;
  v_revision:=md5(v_sessions::text);
  return jsonb_build_object(
    'profile',(select to_jsonb(p) from public.profiles p where p.id=v_uid),
    'sessions',case when p_sessions_revision=v_revision then null else v_sessions end,
    'sessions_revision',v_revision,
    'plans',coalesce((select jsonb_agg(to_jsonb(p) order by p.date) from public.plans p where p.user_id=v_uid),'[]'::jsonb),
    'daily_steps',coalesce((select jsonb_agg(jsonb_build_object('date',d.date,'steps',d.steps,'source',d.source,'updated_at',d.updated_at) order by d.date) from public.daily_steps d where d.user_id=v_uid and d.date>=p_since),'[]'::jsonb),
    'expedition_days',coalesce((select jsonb_agg(jsonb_build_object('event_date',e.event_date,'distance',e.distance,'point_count',e.point_count,'verified',e.verified) order by e.event_date) from public.expedition_days e where e.user_id=v_uid and e.event_date>=p_since),'[]'::jsonb),
    'boss',(select jsonb_build_object('user_id',b.user_id) from public.boss_users b where b.user_id=v_uid)
  );
end
$$;
revoke all on function public.forma_sync_core(date,text) from public,anon;
grant execute on function public.forma_sync_core(date,text) to authenticated;

create or replace function public.forma_sync_members()
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  return jsonb_build_object(
    'leaderboard',coalesce((select jsonb_agg(to_jsonb(l) order by l.rank) from public.current_leaderboard() l),'[]'::jsonb),
    'avatars',coalesce((select jsonb_agg(jsonb_build_object('user_id',a.user_id,'avatar_path',a.avatar_path)) from public.forma_profile_avatars a),'[]'::jsonb),
    'member_latest',coalesce((select jsonb_agg(to_jsonb(m)) from public.forma_member_latest_activity() m),'[]'::jsonb)
  );
end
$$;
revoke all on function public.forma_sync_members() from public,anon;
grant execute on function public.forma_sync_members() to authenticated;

-- One transaction: insert session with stable client ID, native triggers preserve
-- scoring, non-GPS feed and coaching behavior, optionally verified expedition days,
-- GPS-finished event for new clients only, then calendar. Any exception rolls back all.
create or replace function public.forma_save_workout(
  p_row jsonb, p_queued_at timestamptz, p_expedition_days jsonb default '[]'::jsonb,
  p_emit_gps_finish boolean default false
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v public.sessions%rowtype;
  v_stored public.sessions%rowtype;
  v_plan public.plans%rowtype;
  v_new boolean := false;
  v_plan_time timestamptz;
  v_status text;
begin
  if v_uid is null then raise insufficient_privilege; end if;
  if p_row is null or jsonb_typeof(p_row)<>'object' or p_queued_at is null then raise exception 'invalid workout' using errcode='22023'; end if;
  select * into v from jsonb_populate_record(null::public.sessions,p_row);
  if v.id is null or (v.user_id is not null and v.user_id<>v_uid) or v.date is null or v.type is null
    or v.confirmed is distinct from true or v.date>current_date+1 then
    raise exception 'invalid workout identity or date' using errcode='22023';
  end if;
  if p_expedition_days is null or jsonb_typeof(p_expedition_days)<>'array' then raise exception 'invalid expedition days' using errcode='22023'; end if;
  if jsonb_array_length(p_expedition_days)>366 then raise exception 'expedition limit exceeded' using errcode='22023'; end if;
  if jsonb_array_length(p_expedition_days)>0 and (v.type<>'hike' or v.tracking_mode is distinct from 'expedition' or v.gps_verified is distinct from true) then
    raise exception 'expedition requires verified hike' using errcode='22023';
  end if;
  if v.tracking_mode='expedition' and (jsonb_array_length(p_expedition_days)=0 or v.hike_days is distinct from jsonb_array_length(p_expedition_days)) then
    raise exception 'expedition day count mismatch' using errcode='22023';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_expedition_days) r(session_id uuid,user_id uuid,event_date date,distance numeric,point_count integer)
    where (r.session_id is not null and r.session_id<>v.id) or (r.user_id is not null and r.user_id<>v_uid)
      or r.event_date is null or r.event_date<v.date or r.event_date>current_date+1
      or r.distance is null or r.distance<0 or r.point_count is null or r.point_count<2
  ) or exists (
    select 1 from jsonb_to_recordset(p_expedition_days) r(event_date date) group by r.event_date having count(*)>1
  ) then raise exception 'invalid expedition day' using errcode='22023'; end if;

  -- Existing row on replay: return the original persisted data, do not overwrite
  -- a separately edited workout. RLS hides both another member's ID and details.
  select * into v_stored from public.sessions where id=v.id and user_id=v_uid;
  if not found then
    -- Explicit columns: server receipt timestamp, edit timestamp and coach feedback
    -- are not accepted from arbitrary JSON. Native triggers extract coach feedback.
    insert into public.sessions(
      id,user_id,number,type,date,title,distance,duration,steps,gym_group,base_rows,extra_rows,
      confirmed,workout_text,hike_days,hike_distance,combat_type,rating_eligible,tracking_mode,gps_verified,
      moving_duration,avg_speed,max_speed,route_points,started_at,ended_at,distance_corrected,stop_duration,stop_count,
      transport_distance,coach_plan_id,walking_distance,elevation_gain,elevation_min,elevation_max,
      auto_ended,gps_filtered_points,gps_discontinuities,gps_spoof_detected,client_saved_at
    ) values (
      v.id,v_uid,v.number,v.type,v.date,v.title,v.distance,v.duration,v.steps,v.gym_group,v.base_rows,v.extra_rows,
      true,v.workout_text,v.hike_days,v.hike_distance,v.combat_type,coalesce(v.rating_eligible,false),coalesce(v.tracking_mode,'manual'),coalesce(v.gps_verified,false),
      v.moving_duration,v.avg_speed,v.max_speed,v.route_points,v.started_at,v.ended_at,coalesce(v.distance_corrected,false),v.stop_duration,coalesce(v.stop_count,0),
      v.transport_distance,v.coach_plan_id,v.walking_distance,v.elevation_gain,v.elevation_min,v.elevation_max,
      coalesce(v.auto_ended,false),coalesce(v.gps_filtered_points,0),coalesce(v.gps_discontinuities,0),coalesce(v.gps_spoof_detected,false),p_queued_at
    ) on conflict(id) do nothing returning * into v_stored;
    v_new:=found;
    if not v_new then select * into v_stored from public.sessions where id=v.id and user_id=v_uid; end if;
  end if;
  if v_stored.id is null or v_stored.user_id<>v_uid or v_stored.date is distinct from v.date
      or v_stored.type is distinct from v.type or v_stored.coach_plan_id is distinct from v.coach_plan_id
      or v_stored.confirmed is distinct from true then
    raise exception 'workout identity conflict' using errcode='23505';
  end if;

  if jsonb_array_length(p_expedition_days)>0 then
    if v_stored.tracking_mode is distinct from 'expedition' or v_stored.gps_verified is distinct from true
      or v_stored.hike_days is distinct from jsonb_array_length(p_expedition_days) then
      raise exception 'stored expedition mismatch' using errcode='23505';
    end if;
    insert into public.expedition_days(session_id,user_id,event_date,distance,point_count,verified)
      select v_stored.id,v_uid,r.event_date,r.distance,r.point_count,true
      from jsonb_to_recordset(p_expedition_days) r(event_date date,distance numeric,point_count integer)
      order by r.event_date
    on conflict(session_id,event_date) do nothing;
    if exists (
      select 1 from jsonb_to_recordset(p_expedition_days) r(event_date date,distance numeric,point_count integer)
      left join public.expedition_days e on e.session_id=v_stored.id and e.event_date=r.event_date and e.user_id=v_uid
      where e.id is null or e.distance is distinct from r.distance or e.point_count is distinct from r.point_count or not e.verified
    ) or (select count(*) from public.expedition_days e where e.session_id=v_stored.id and e.user_id=v_uid)<>jsonb_array_length(p_expedition_days) then
      raise exception 'expedition day conflict' using errcode='23505';
    end if;
    -- The regular session trigger runs before expedition_days inserts. A private
    -- trigger schedules recalculation for changed expedition days (defined below).
  end if;

  if v_new and p_emit_gps_finish and v_stored.gps_verified then
    insert into public.feed_events(actor_id,event_type,activity_type,session_id,title,payload)
      values(v_uid,'gps_finished',v_stored.type,v_stored.id,coalesce(v_stored.title,v_stored.type),
        jsonb_build_object('activity_date',v_stored.date,'distance',v_stored.distance,'duration',v_stored.duration,
        'moving_duration',v_stored.moving_duration,'stop_duration',v_stored.stop_duration,'stop_count',v_stored.stop_count,
        'transport_distance',v_stored.transport_distance,'avg_speed',v_stored.avg_speed,'max_speed',v_stored.max_speed));
  end if;

  v_plan_time:=least(coalesce(v_stored.client_saved_at,p_queued_at),v_stored.created_at);
  v_status:=case when v_stored.type='walk' and coalesce(v_stored.steps,0)<10000 then 'planned' else 'completed' end;
  insert into public.plans as p(user_id,date,type,custom_title,status,updated_at)
    values(v_uid,v_stored.date,v_stored.type,v_stored.title,v_status,v_plan_time)
  on conflict(user_id,date) do update
    set type=excluded.type,custom_title=excluded.custom_title,status=excluded.status,updated_at=excluded.updated_at
    where p.updated_at<excluded.updated_at
      or (p.updated_at=excluded.updated_at and (p.type is distinct from excluded.type or p.custom_title is distinct from excluded.custom_title or p.status is distinct from excluded.status));
  select * into v_plan from public.plans where user_id=v_uid and date=v_stored.date;
  if not found then raise exception 'calendar confirmation unavailable'; end if;
  return jsonb_build_object('row',to_jsonb(v_stored),'plan',to_jsonb(v_plan));
end
$$;
revoke all on function public.forma_save_workout(jsonb,timestamptz,jsonb,boolean) from public,anon;
grant execute on function public.forma_save_workout(jsonb,timestamptz,jsonb,boolean) to authenticated;

-- A verified expedition day can alter score even after the session insert trigger.
-- Keep it consistent for legacy direct writes and the new transactional RPC.
create or replace function private.forma_expedition_points_changed()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' then
    insert into private.forma_step_recalc_pending(txn,user_id)
      select distinct txid_current(),user_id from new_rows where verified order by user_id on conflict do nothing;
  elsif tg_op='DELETE' then
    insert into private.forma_step_recalc_pending(txn,user_id)
      select distinct txid_current(),user_id from old_rows where verified order by user_id on conflict do nothing;
  elsif tg_op='UPDATE' then
    insert into private.forma_step_recalc_pending(txn,user_id)
      select distinct txid_current(),user_id from (
        select n.user_id from new_rows n left join old_rows o using(id)
        where n.verified and (o.id is null or n.user_id is distinct from o.user_id or n.event_date is distinct from o.event_date or not o.verified)
        union
        select o.user_id from old_rows o left join new_rows n using(id)
        where o.verified and (n.id is null or n.user_id is distinct from o.user_id or n.event_date is distinct from o.event_date or not n.verified)
      ) changed order by user_id on conflict do nothing;
  end if;
  return null;
end
$$;
revoke all on function private.forma_expedition_points_changed() from public,anon,authenticated,service_role;
drop trigger if exists forma_expedition_score_insert on public.expedition_days;
drop trigger if exists forma_expedition_score_update on public.expedition_days;
drop trigger if exists forma_expedition_score_delete on public.expedition_days;
create trigger forma_expedition_score_insert after insert on public.expedition_days referencing new table as new_rows for each statement execute function private.forma_expedition_points_changed();
create trigger forma_expedition_score_update after update on public.expedition_days referencing old table as old_rows new table as new_rows for each statement execute function private.forma_expedition_points_changed();
create trigger forma_expedition_score_delete after delete on public.expedition_days referencing old table as old_rows for each statement execute function private.forma_expedition_points_changed();

commit;

-- Proposed optional indexes, apply separately with CONCURRENTLY only after EXPLAIN
-- on staging and production schema review; no index DDL in this transaction:
-- create index concurrently if not exists forma_expedition_user_date_idx on public.expedition_days(user_id,event_date) where verified;
-- create index concurrently if not exists forma_sessions_latest_member_idx on public.sessions(user_id,date desc,created_at desc) where confirmed and rating_eligible;
-- create index concurrently if not exists forma_hookah_user_date_idx on public.hookah_events(user_id,event_date) where not coalesce(is_bonus,false);
