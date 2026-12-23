create role anon; create role authenticated; create role service_role; create schema auth; create schema private; grant usage on schema auth,public,private to authenticated,anon,service_role; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create table public.admin_notifications("id" uuid default gen_random_uuid() not null, "recipient_user_id" uuid not null, "type" text not null, "title" text not null, "member_name" text, "member_email" text, "source_id" uuid, "created_at" timestamp with time zone default now() not null, "read_at" timestamp with time zone, primary key(id));
create table public.coach_workout_plans("id" uuid default gen_random_uuid() not null, "user_id" uuid not null, "title" text not null, "scheduled_date" date, "exercises" jsonb not null, "notes" text default ''::text not null, "status" text default 'published'::text not null, "created_at" timestamp with time zone default now() not null, "source_session_id" uuid, constraint "coach_workout_plans_exercises_check" CHECK (((jsonb_typeof(exercises) = 'array'::text) AND ((jsonb_array_length(exercises) >= 1) AND (jsonb_array_length(exercises) <= 30)))), constraint "coach_workout_plans_status_check" CHECK ((status = ANY (ARRAY['published'::text, 'archived'::text]))), constraint "coach_workout_plans_pkey" PRIMARY KEY (id));
create table public.daily_steps("user_id" uuid not null, "date" date not null, "steps" integer default 0 not null, "source" text default 'health_connect'::text not null, "updated_at" timestamp with time zone default now() not null, constraint "daily_steps_steps_check" CHECK ((steps >= 0)), constraint "daily_steps_pkey" PRIMARY KEY (user_id, date));
create table public.expedition_days("id" uuid default gen_random_uuid() not null, "session_id" uuid not null, "user_id" uuid not null, "event_date" date not null, "distance" numeric default 0 not null, "point_count" integer default 0 not null, "verified" boolean default false not null, "created_at" timestamp with time zone default now() not null, primary key(id), unique(session_id,event_date));
create table public.feed_events("id" uuid default gen_random_uuid() not null, "actor_id" uuid not null, "event_type" text not null, "activity_type" text, "session_id" uuid, "title" text, "payload" jsonb default '{}'::jsonb not null, "created_at" timestamp with time zone default now() not null, constraint "feed_events_event_type_check" CHECK ((event_type = ANY (ARRAY['new_user'::text, 'gps_started'::text, 'gps_finished'::text, 'activity_saved'::text]))), constraint "feed_events_pkey" PRIMARY KEY (id));
create table public.profiles("id" uuid not null, "name" text not null, "points" integer default 0 not null, "joined_at" timestamp with time zone default now() not null, "last_points_at" timestamp with time zone, "updated_at" timestamp with time zone default now() not null, "name_changed_at" timestamp with time zone, "body_weight_kg" numeric, constraint "profiles_body_weight_kg_check" CHECK (((body_weight_kg >= (20)::numeric) AND (body_weight_kg <= (400)::numeric))), constraint "profiles_name_check" CHECK (((char_length(TRIM(BOTH FROM name)) >= 1) AND (char_length(TRIM(BOTH FROM name)) <= 80))), constraint "profiles_pkey" PRIMARY KEY (id));
create table public.sessions("id" uuid default gen_random_uuid() not null, "user_id" uuid not null, "number" integer, "type" text not null, "date" date not null, "title" text, "distance" numeric, "duration" integer, "steps" bigint, "gym_group" text, "base_rows" jsonb, "extra_rows" jsonb, "created_at" timestamp with time zone default now() not null, "confirmed" boolean default true not null, "workout_text" text, "hike_days" integer, "hike_distance" numeric, "combat_type" text, "rating_eligible" boolean default false not null, "tracking_mode" text default 'manual'::text not null, "gps_verified" boolean default false not null, "moving_duration" integer, "avg_speed" numeric, "max_speed" numeric, "route_points" jsonb, "started_at" timestamp with time zone, "ended_at" timestamp with time zone, "edited_at" timestamp with time zone, "distance_corrected" boolean default false not null, "stop_duration" integer, "stop_count" integer default 0 not null, "transport_distance" numeric, "coach_plan_id" uuid, "coach_feedback" text, "walking_distance" numeric, "elevation_gain" numeric, "elevation_min" numeric, "elevation_max" numeric, "auto_ended" boolean default false not null, "gps_filtered_points" integer default 0 not null, "gps_discontinuities" integer default 0 not null, "gps_spoof_detected" boolean default false not null, constraint "sessions_hike_distance_check" CHECK (((hike_distance IS NULL) OR (hike_distance >= (0)::numeric))), constraint "sessions_hike_days_check" CHECK (((hike_days IS NULL) OR (hike_days >= 1))), constraint "sessions_type_check" CHECK ((type = ANY (ARRAY['gym'::text, 'bike'::text, 'run'::text, 'workout'::text, 'walk'::text, 'hike'::text, 'combat'::text, 'crossfit'::text, 'moto'::text, 'flaneuring'::text]))), constraint "sessions_pkey" PRIMARY KEY (id), constraint "sessions_user_id_number_key" UNIQUE (user_id, number));
create table public.boss_users("user_id" uuid not null, "hookah_started_on" date default CURRENT_DATE not null, "created_at" timestamp with time zone default now() not null, "hookah_program_started_on" date, primary key(user_id));
create table public.forma_profile_avatars("user_id" uuid not null, "avatar_path" text not null, "updated_at" timestamp with time zone default now() not null, primary key(user_id));
create table public.gym_templates("user_id" uuid not null, "gym_group" text not null, "base_rows" jsonb default '[]'::jsonb not null, "extra_rows" jsonb default '[]'::jsonb not null, "updated_at" timestamp with time zone default now() not null, primary key(user_id,gym_group));
create table public.hookah_events("id" uuid default gen_random_uuid() not null, "user_id" uuid not null, "event_date" date not null, "smoked_at" timestamp with time zone default now() not null, "is_bonus" boolean default false not null, primary key(id));
create table public.plans("user_id" uuid not null, "date" date not null, "type" text not null, "custom_title" text, "status" text default 'planned'::text not null, "updated_at" timestamp with time zone default now() not null, constraint "plans_status_check" CHECK ((status = ANY (ARRAY['planned'::text, 'completed'::text]))), constraint "plans_type_check" CHECK ((type = ANY (ARRAY['gym'::text, 'bike'::text, 'run'::text, 'workout'::text, 'walk'::text, 'hike'::text, 'combat'::text, 'crossfit'::text, 'moto'::text, 'flaneuring'::text]))), constraint "plans_pkey" PRIMARY KEY (user_id, date));
create index sessions_user_date_idx on public.sessions(user_id,date,number);
create index profiles_last_points_idx on public.profiles(last_points_at);
create index profiles_points_idx on public.profiles(points desc);
create index feed_events_actor_idx on public.feed_events(actor_id,created_at desc);
create index feed_events_created_idx on public.feed_events(created_at desc);
create index coach_workout_plans_user_created on public.coach_workout_plans(user_id,created_at desc);
create unique index coach_plan_by_source_session on public.coach_workout_plans(source_session_id) where source_session_id is not null;
create unique index hookah_bonus_one_per_day_idx on public.hookah_events(user_id,event_date) where is_bonus;
create unique index one_completed_session_per_coach_plan on public.sessions(user_id,coach_plan_id) where coach_plan_id is not null and confirmed; alter table public.expedition_days add foreign key(session_id) references public.sessions(id); alter table public.feed_events add foreign key(session_id) references public.sessions(id); alter table public.sessions add foreign key(coach_plan_id) references public.coach_workout_plans(id); grant select,insert,update,delete on all tables in schema public to authenticated,service_role;
create function private.coach_access_active() returns boolean language sql stable as $$ select auth.uid() is not null $$; create function private.coach_plan_owned(p uuid) returns boolean language sql stable security definer as $$ select exists(select 1 from public.coach_workout_plans where user_id=auth.uid() and id=p) $$;
alter table public.boss_users enable row level security;
alter table public.coach_workout_plans enable row level security;
alter table public.daily_steps enable row level security;
alter table public.expedition_days enable row level security;
alter table public.feed_events enable row level security;
alter table public.forma_profile_avatars enable row level security;
alter table public.gym_templates enable row level security;
alter table public.plans enable row level security;
alter table public.profiles enable row level security;
alter table public.sessions enable row level security;
create policy "Boss can read own role" on public.boss_users as permissive for SELECT to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Member reads own coach plans" on public.coach_workout_plans as permissive for SELECT to authenticated using (((( SELECT auth.uid() AS uid) = user_id) AND ( SELECT private.coach_access_active() AS coach_access_active)));
create policy "Users can delete own daily steps" on public.daily_steps as permissive for DELETE to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can insert own daily steps" on public.daily_steps as permissive for INSERT to authenticated with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can read own daily steps" on public.daily_steps as permissive for SELECT to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can update own daily steps" on public.daily_steps as permissive for UPDATE to authenticated using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "expedition_days_own_delete" on public.expedition_days as permissive for DELETE to authenticated using ((user_id = auth.uid()));
create policy "expedition_days_own_insert" on public.expedition_days as permissive for INSERT to authenticated with check ((user_id = auth.uid()));
create policy "expedition_days_own_select" on public.expedition_days as permissive for SELECT to authenticated using ((user_id = auth.uid()));
create policy "expedition_days_own_update" on public.expedition_days as permissive for UPDATE to authenticated using ((user_id = auth.uid())) with check ((user_id = auth.uid()));
create policy "feed_events_insert_own_gps" on public.feed_events as permissive for INSERT to authenticated with check (((actor_id = auth.uid()) AND (event_type = ANY (ARRAY['gps_started'::text, 'gps_finished'::text]))));
create policy "feed_events_read_all" on public.feed_events as permissive for SELECT to authenticated using (true);
create policy "forma_profile_avatars_delete" on public.forma_profile_avatars as permissive for DELETE to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "forma_profile_avatars_insert" on public.forma_profile_avatars as permissive for INSERT to authenticated with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "forma_profile_avatars_read" on public.forma_profile_avatars as permissive for SELECT to authenticated using (true);
create policy "forma_profile_avatars_update" on public.forma_profile_avatars as permissive for UPDATE to authenticated using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "own templates all" on public.gym_templates as permissive for ALL to authenticated using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "own plans delete" on public.plans as permissive for DELETE to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "own plans insert" on public.plans as permissive for INSERT to authenticated with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "own plans select" on public.plans as permissive for SELECT to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "own plans update" on public.plans as permissive for UPDATE to authenticated using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "profiles readable by members" on public.profiles as permissive for SELECT to authenticated using (true);
create policy "own sessions delete" on public.sessions as permissive for DELETE to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Coach completion requires own active plan" on public.sessions as restrictive for INSERT to authenticated with check (((coach_plan_id IS NULL) OR (( SELECT private.coach_access_active() AS coach_access_active) AND private.coach_plan_owned(coach_plan_id))));
create policy "own sessions insert" on public.sessions as permissive for INSERT to authenticated with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "own sessions read" on public.sessions as permissive for SELECT to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Coach history keeps plan ownership" on public.sessions as restrictive for UPDATE to authenticated using (((coach_plan_id IS NULL) OR private.coach_plan_owned(coach_plan_id))) with check (((coach_plan_id IS NULL) OR private.coach_plan_owned(coach_plan_id)));
create policy "own sessions update" on public.sessions as permissive for UPDATE to authenticated using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
CREATE OR REPLACE FUNCTION public.forma_season_start(p_date date)
 RETURNS date
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case
    when extract(month from p_date) in (12) then make_date(extract(year from p_date)::int, 12, 1)
    when extract(month from p_date) in (1,2) then make_date(extract(year from p_date)::int - 1, 12, 1)
    when extract(month from p_date) between 3 and 5 then make_date(extract(year from p_date)::int, 3, 1)
    when extract(month from p_date) between 6 and 8 then make_date(extract(year from p_date)::int, 6, 1)
    else make_date(extract(year from p_date)::int, 9, 1)
  end;
$function$
;
CREATE OR REPLACE FUNCTION public.forma_active_days(p_user_id uuid, p_start date, p_end date)
 RETURNS TABLE(event_date date, gps_bonus integer, label text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with active_rows as (
    select s.date as event_date,
      case when s.type='bike' and coalesce(s.gps_verified,false)=true and coalesce(s.distance,0)>100
        and s.avg_speed is not null and s.avg_speed<=50 then 5 else 0 end::int as gps_bonus,
      case s.type
        when 'gym' then 'Тренажёрка'
        when 'bike' then 'Велосипед' || case when coalesce(s.distance,0)>0 then ' '||trim(to_char(s.distance,'FM999999990D9'))||' км' else '' end
        when 'run' then 'Бег' || case when coalesce(s.distance,0)>0 then ' '||trim(to_char(s.distance,'FM999999990D9'))||' км' else '' end
        when 'workout' then 'Воркаут'
        when 'hike' then 'ПВД / Поход' || case when coalesce(s.distance,s.hike_distance,0)>0 then ' '||trim(to_char(coalesce(s.distance,s.hike_distance),'FM999999990D9'))||' км' else '' end
        when 'combat' then 'Единоборства'
        when 'crossfit' then 'CrossFit'
        when 'moto' then 'Мото' || case when coalesce(s.distance,0)>0 then ' '||trim(to_char(s.distance,'FM999999990D9'))||' км' else '' end
        when 'flaneuring' then 'Фланирование' || case when coalesce(s.walking_distance,0)>0 then ' · пешком '||trim(to_char(s.walking_distance,'FM999999990D9'))||' км' else '' end
        else 'Активность' end as label
    from public.sessions s
    where s.user_id=p_user_id and s.confirmed=true and s.rating_eligible=true
      and s.date between p_start and p_end
      and s.type in ('gym','bike','run','workout','hike','combat','crossfit','moto','flaneuring')
    union all
    select d.date,0::int,'15 000+ шагов'
    from public.daily_steps d
    where d.user_id=p_user_id and d.date between p_start and p_end and coalesce(d.steps,0)>=15000
    union all
    select e.event_date,0::int,'Многодневный поход'
    from public.expedition_days e
    where e.user_id=p_user_id and e.event_date between p_start and p_end and e.verified=true
  )
  select a.event_date,max(a.gps_bonus)::int,
         string_agg(distinct a.label,' · ' order by a.label)
  from active_rows a
  group by a.event_date
  order by a.event_date;
$function$
;
CREATE OR REPLACE FUNCTION public.forma_user_last_active(p_user_id uuid, p_start date, p_end date)
 RETURNS date
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select max(event_date) from public.forma_active_days(p_user_id,p_start,p_end);
$function$
;
CREATE OR REPLACE FUNCTION public.forma_user_sport_points(p_user_id uuid, p_start date, p_end date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r record; v_score integer:=0; v_streak integer:=0; v_prev date:=null; v_recovery date:=null;
  v_anchor date:=null; v_gap integer:=0; v_penalty integer:=0; v_bonus integer:=0; v_recovery_activity boolean:=false;
begin
  for r in select * from public.forma_active_days(p_user_id,'-infinity'::date,p_end) order by event_date loop
    v_recovery_activity:=false;
    if v_recovery is not null and r.event_date=v_recovery then
      v_recovery_activity:=true;v_recovery:=null;v_prev:=null;v_streak:=0;v_anchor:=r.event_date;
    else
      if v_recovery is not null and r.event_date>v_recovery then
        v_anchor:=v_recovery;v_recovery:=null;v_prev:=null;v_streak:=0;
      end if;
      if v_anchor is not null then
        v_gap:=r.event_date-v_anchor;
        v_penalty:=greatest(v_gap-4,0);
        if v_penalty>0 then v_score:=greatest(0,v_score-v_penalty); end if;
      end if;
      if v_prev is not null and r.event_date=v_prev+1 then v_streak:=v_streak+1; else v_streak:=1; end if;
      v_prev:=r.event_date;v_anchor:=r.event_date;
    end if;
    v_bonus:=case when v_recovery_activity then 0 else greatest(v_streak-1,0) end;
    if r.event_date>=p_start then v_score:=v_score+5+v_bonus+coalesce(r.gps_bonus,0); end if;
    if not v_recovery_activity and v_streak=6 then
      v_recovery:=r.event_date+1;v_anchor:=v_recovery;v_prev:=null;v_streak:=0;
    end if;
  end loop;
  if coalesce(v_recovery,v_anchor) is not null then
    v_score:=greatest(0,v_score-greatest((p_end-coalesce(v_recovery,v_anchor))-3,0));
  end if;
  return v_score;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.forma_user_series_count(p_user_id uuid, p_start date, p_end date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r record; v_streak integer:=0; v_prev date:=null; v_recovery date:=null; v_count integer:=0;
begin
  for r in select event_date from public.forma_active_days(p_user_id,'-infinity'::date,p_end) order by event_date loop
    if v_recovery is not null and r.event_date=v_recovery then
      v_recovery:=null;v_prev:=null;v_streak:=0;continue;
    elsif v_recovery is not null and r.event_date>v_recovery then
      v_recovery:=null;v_prev:=null;v_streak:=0;
    end if;
    if v_prev is not null and r.event_date=v_prev+1 then v_streak:=v_streak+1; else v_streak:=1; end if;
    v_prev:=r.event_date;
    if v_streak=6 then
      if r.event_date>=p_start then v_count:=v_count+1; end if;v_recovery:=r.event_date+1;v_prev:=null;v_streak:=0;
    end if;
  end loop;
  return v_count;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.forma_period_scores(p_start date, p_end date)
 RETURNS TABLE(id uuid, name text, joined_at timestamp with time zone, points integer, last_active_date date)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select p.id,p.name,p.joined_at,
    (
      public.forma_user_sport_points(p.id,p_start,p_end)
      -2*(select count(*)::int from public.hookah_events h
          where h.user_id=p.id and h.event_date between p_start and p_end and coalesce(h.is_bonus,false)=false)
    )::int as points,
    public.forma_user_last_active(p.id,p_start,p_end)
  from public.profiles p;
$function$
;
CREATE OR REPLACE FUNCTION public.current_leaderboard()
 RETURNS TABLE(id uuid, name text, points integer, rank bigint, series_count integer)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with ranked as (
    select s.*,row_number() over(order by s.points desc,s.joined_at asc,s.name asc)::bigint as rank
    from public.forma_period_scores(public.forma_season_start(current_date),current_date) s
  )
  select r.id,r.name,r.points,r.rank,
    public.forma_user_series_count(r.id,public.forma_season_start(current_date),current_date)::int
  from ranked r order by r.rank;
$function$
;
CREATE OR REPLACE FUNCTION public.forma_member_latest_activity()
 RETURNS TABLE(user_id uuid, activity_type text, activity_date date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select distinct on (s.user_id)
    s.user_id, s.type::text, s.date
  from public.sessions s
  where (select auth.uid()) is not null
    and s.confirmed = true
    and coalesce(s.rating_eligible,true) = true
  order by s.user_id,s.date desc,s.created_at desc;
$function$
;
CREATE OR REPLACE FUNCTION public.recalculate_user_points(p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_points integer:=0;
begin
  select s.points
  into v_points
  from public.forma_period_scores(public.forma_season_start(current_date),current_date) s
  where s.id=p_user_id;

  update public.profiles
  set points=coalesce(v_points,0),updated_at=now()
  where id=p_user_id;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.sessions_points_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  target_user uuid;
  earns boolean;
begin
  target_user:=coalesce(new.user_id,old.user_id);

  if tg_op in ('INSERT','UPDATE') then
    earns:=(
      new.confirmed=true
      and new.date<=current_date
      and (
        new.type in ('gym','bike','workout','hike','combat')
        or (new.type='walk' and coalesce(new.steps,0)>=10000)
      )
    );
    if earns then
      update public.profiles set last_points_at=now() where id=new.user_id;
    end if;
  end if;

  perform public.recalculate_user_points(target_user);

  if tg_op='UPDATE' and old.user_id is distinct from new.user_id then
    perform public.recalculate_user_points(old.user_id);
  end if;

  return coalesce(new,old);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.feed_session_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if coalesce(new.gps_verified,false) then return new; end if;
  insert into public.feed_events(actor_id,event_type,activity_type,session_id,title,payload)
  values(
    new.user_id,'activity_saved',new.type,new.id,coalesce(new.title,new.type),
    jsonb_build_object(
      'distance',new.distance,'duration',new.duration,'moving_duration',new.moving_duration,
      'stop_duration',new.stop_duration,'stop_count',new.stop_count,
      'avg_speed',new.avg_speed,'max_speed',new.max_speed,'hike_days',new.hike_days
    )
  );
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.daily_steps_points_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  target_user uuid;
begin
  target_user:=coalesce(new.user_id,old.user_id);
  perform public.recalculate_user_points(target_user);

  if tg_op='UPDATE' and old.user_id is distinct from new.user_id then
    perform public.recalculate_user_points(old.user_id);
  end if;

  return coalesce(new,old);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.enforce_expedition_day_verification()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  new.verified := coalesce(new.point_count,0)>=2;
  return new;
end;
$function$
;
create trigger daily_steps_points_after_change after insert or update or delete on public.daily_steps for each row execute function public.daily_steps_points_trigger(); create trigger sessions_points_after_change after insert or update or delete on public.sessions for each row execute function public.sessions_points_trigger(); create trigger trg_feed_session_insert after insert on public.sessions for each row execute function public.feed_session_event(); create trigger trg_expedition_day_verification before insert or update on public.expedition_days for each row execute function public.enforce_expedition_day_verification();

