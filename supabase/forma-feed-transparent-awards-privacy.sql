
create table if not exists private.forma_feed_preferences (
 user_id uuid primary key references public.profiles(id) on delete cascade,
 publish_activity_feed boolean not null default true,
 updated_at timestamptz not null default now()
);
alter table private.forma_feed_preferences enable row level security;
revoke all on table private.forma_feed_preferences from public,anon,authenticated;

create or replace function public.forma_get_feed_privacy() returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then raise insufficient_privilege; end if;
 return coalesce((select p.publish_activity_feed from private.forma_feed_preferences p where p.user_id=auth.uid()),true);
end;
$$;
revoke all on function public.forma_get_feed_privacy() from public,anon;
grant execute on function public.forma_get_feed_privacy() to authenticated,service_role;

create or replace function public.forma_set_feed_privacy(p_publish boolean) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise insufficient_privilege; end if;
 if p_publish is null then raise exception 'missing privacy preference'; end if;
 insert into private.forma_feed_preferences(user_id,publish_activity_feed) values(auth.uid(),p_publish)
 on conflict(user_id) do update set publish_activity_feed=excluded.publish_activity_feed,updated_at=now();
 return p_publish;
end;
$$;
revoke all on function public.forma_set_feed_privacy(boolean) from public,anon;
grant execute on function public.forma_set_feed_privacy(boolean) to authenticated,service_role;

create or replace function private.forma_feed_visible(p_actor uuid) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select ns.publish_activity_feed from private.forma_feed_preferences ns where ns.user_id=p_actor),true);
$$;
revoke all on function private.forma_feed_visible(uuid) from public,anon;
grant execute on function private.forma_feed_visible(uuid) to authenticated,service_role;

alter policy feed_events_read_all on public.feed_events using (private.forma_feed_visible(actor_id));
-- Preserve authentication, existing insert policy and own-only notification settings.

create or replace function private.forma_step_feed_id(p_user uuid,p_date date) returns uuid language sql immutable set search_path='' as $$
 select md5('forma:steps:15000:'||p_user::text||':'||p_date::text)::uuid;
$$;
revoke all on function private.forma_step_feed_id(uuid,date) from public,anon,authenticated;

create or replace function private.forma_publish_steps_feed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.steps>=15000 then
   insert into public.feed_events(id,actor_id,event_type,activity_type,title,payload,created_at)
   values(private.forma_step_feed_id(new.user_id,new.date),new.user_id,'activity_saved','steps','15 000+ шагов',
      jsonb_build_object('activity_date',new.date),greatest(new.date::timestamp at time zone 'Europe/Moscow',least(now(),((new.date+1)::timestamp at time zone 'Europe/Moscow')-interval '1 microsecond')))
   on conflict(id) do nothing;
 end if;
 return new;
end;
$$;
revoke all on function private.forma_publish_steps_feed() from public,anon,authenticated;
create trigger forma_publish_steps_feed after insert or update of steps,user_id,date on public.daily_steps for each row execute function private.forma_publish_steps_feed();

-- Backfill only verified-by-current-scoring threshold rows; do not modify daily_steps, sessions or points.
insert into public.feed_events(id,actor_id,event_type,activity_type,title,payload,created_at)
 select private.forma_step_feed_id(d.user_id,d.date),d.user_id,'activity_saved','steps','15 000+ шагов',
 jsonb_build_object('activity_date',d.date),greatest(d.date::timestamp at time zone 'Europe/Moscow',least(d.updated_at,((d.date+1)::timestamp at time zone 'Europe/Moscow')-interval '1 microsecond'))
 from public.daily_steps d join public.profiles p on p.id=d.user_id
 where d.steps>=15000 on conflict(id) do nothing;

create or replace function private.forma_feed_day_awards(p_actor uuid,p_end date)
returns table(event_date date,series_day int,bonus int,gps_bonus int) language plpgsql stable set search_path='' as $$
declare r record; prior_date date; recovery_date date; run_day int:=0;
begin
 for r in select a.event_date,a.gps_bonus from public.forma_active_days(p_actor,'-infinity'::date,p_end) a order by a.event_date loop
  event_date:=r.event_date; gps_bonus:=coalesce(r.gps_bonus,0);
  if recovery_date is not null and r.event_date=recovery_date then
   recovery_date:=null;prior_date:=null;run_day:=0;series_day:=0;bonus:=0;return next;continue;
  elsif recovery_date is not null and r.event_date>recovery_date then recovery_date:=null;prior_date:=null;run_day:=0;
  end if;
  if prior_date is not null and r.event_date=prior_date+1 then run_day:=run_day+1; else run_day:=1;end if;
  prior_date:=r.event_date;series_day:=run_day;bonus:=greatest(run_day-1,0);return next;
  if run_day=6 then recovery_date:=r.event_date+1;prior_date:=null;run_day:=0;end if;
 end loop;
end;
$$;
revoke all on function private.forma_feed_day_awards(uuid,date) from public,anon,authenticated;

create or replace function public.feed_recent(p_limit integer default 80)
returns table(id uuid, actor_id uuid, actor_name text, event_type text, activity_type text, session_id uuid, title text, payload jsonb, created_at timestamptz)
language sql security definer set search_path='' as $$
 with visible_profiles as materialized (
   select p.id,p.name from public.profiles p where auth.uid() is not null and private.forma_feed_visible(p.id)
 ),
 mapped as materialized (
   select e.id,e.actor_id,p.name as actor_name,e.event_type,e.activity_type,
    coalesce(e.session_id,g.sid) session_id,
    e.title,e.payload,e.created_at
   from public.feed_events e join visible_profiles p on p.id=e.actor_id
   left join lateral (
     select case when count(*)=1 then min(s.id::text)::uuid end sid
     from public.sessions s
     where e.event_type='gps_finished' and e.session_id is null and s.user_id=e.actor_id and s.type=e.activity_type
      and s.gps_verified=true and abs(extract(epoch from (s.created_at-e.created_at)))<86400
      and s.distance::text=e.payload->>'distance' and s.duration::text=e.payload->>'duration'
   ) g on true
 ),
 -- Every confirmed saved session missing its corresponding feed row gets a stable display event.
 absent_sessions as (
   select md5('forma:session:'||s.id::text)::uuid as id,s.user_id as actor_id,p.name as actor_name,
     'activity_saved'::text event_type,s.type::text activity_type,s.id as session_id,coalesce(s.title,s.type) title,
     jsonb_build_object('distance',s.distance,'duration',s.duration,'hike_days',s.hike_days,'activity_date',s.date) payload,
     coalesce(s.created_at,s.date::timestamp at time zone 'Europe/Moscow') created_at
   from public.sessions s join visible_profiles p on p.id=s.user_id
   where s.confirmed=true and s.date>=public.forma_season_start(current_date)
     and s.type in ('gym','bike','run','workout','hike','combat','crossfit','moto','flaneuring')
     and not exists(select 1 from mapped m where m.actor_id=s.user_id and m.session_id=s.id and m.event_type in ('activity_saved','gps_finished'))
 ),
 expedition_only as (
   select md5('forma:expedition-day:'||x.id::text)::uuid as id,x.user_id actor_id,p.name as actor_name,
    'activity_saved'::text event_type,'hike'::text activity_type,null::uuid session_id,'Многодневный поход'::text title,
    jsonb_build_object('distance',x.distance,'activity_date',x.event_date,'expedition_day_id',x.id) payload,
    greatest(x.event_date::timestamp at time zone 'Europe/Moscow',least(x.created_at,((x.event_date+1)::timestamp at time zone 'Europe/Moscow')-interval '1 microsecond')) created_at
   from public.expedition_days x join visible_profiles p on p.id=x.user_id
   where x.verified=true and x.event_date>=public.forma_season_start(current_date)
   and not exists(select 1 from public.sessions s where s.id=x.session_id and s.date=x.event_date and s.confirmed=true and s.rating_eligible=true)
 ),
 combined as (
   select * from mapped union all select * from absent_sessions union all select * from expedition_only
 ), normalized as (
   select c.*,
     case when st.date is not null then st.date when ex.event_date is not null then ex.event_date else s.date end as event_day,
     case when c.event_type not in ('activity_saved','gps_finished') then false
          when c.activity_type='steps' then st.date is not null
          when ex.event_date is not null then true
          else coalesce(s.confirmed and s.rating_eligible and s.type in ('gym','bike','run','workout','hike','combat','crossfit','moto','flaneuring'),false)
     end eligible,
     case when s.type='bike' and s.gps_verified=true and s.distance>100 and s.avg_speed<=50 and s.confirmed and s.rating_eligible then true else false end gps_eligible,
     case when c.event_type='activity_saved' and c.activity_type='gym' then case when s.coach_plan_id is null then 'Тренировка' else private.forma_coach_feed_title(cp.title) end else c.title end base_title,
     case when s.date is not null then greatest(s.date::timestamp at time zone 'Europe/Moscow',least(coalesce(s.ended_at,s.created_at,c.created_at),((s.date+1)::timestamp at time zone 'Europe/Moscow')-interval '1 microsecond')) else c.created_at end occurred_at
   from combined c left join public.sessions s on s.id=c.session_id and s.user_id=c.actor_id and s.type=c.activity_type
   left join public.coach_workout_plans cp on cp.id=s.coach_plan_id and cp.user_id=s.user_id and s.type='gym'
   left join public.daily_steps st on c.event_type='activity_saved' and c.activity_type='steps' and st.user_id=c.actor_id and st.steps>=15000 and private.forma_step_feed_id(st.user_id,st.date)=c.id
   left join public.expedition_days ex on c.event_type='activity_saved' and c.activity_type='hike' and c.session_id is null and ex.user_id=c.actor_id and ex.verified=true and md5('forma:expedition-day:'||ex.id::text)::uuid=c.id
   where c.activity_type is distinct from 'steps' or st.date is not null
 ),
 ranked as (
   select n.*,
     row_number() over(partition by n.actor_id,n.event_day order by n.eligible desc,n.occurred_at,n.id) as base_rank,
     row_number() over(partition by n.actor_id,n.event_day order by n.gps_eligible desc,n.occurred_at,n.id) as gps_rank
   from normalized n
 ),
 recent as materialized (select * from ranked order by created_at desc,id desc limit greatest(1,least(coalesce(p_limit,80),200))),
 awards as materialized (
   select a.actor_id,d.* from (select distinct r.actor_id from recent r where r.eligible) a
   cross join lateral private.forma_feed_day_awards(a.actor_id,current_date) d
 ), scored as (
   select r.*,case when r.eligible and r.base_rank=1 and a.event_date is not null then 5 else 0 end base_points,
     case when r.eligible and r.base_rank=1 then coalesce(a.bonus,0) else 0 end series_bonus,
     case when r.eligible and r.base_rank=1 then coalesce(a.series_day,0) else 0 end streak_day,
     case when r.gps_eligible and r.gps_rank=1 then coalesce(a.gps_bonus,0) else 0 end gps_points
   from recent r left join awards a on a.actor_id=r.actor_id and a.event_date=r.event_day
 )
 select s.id,s.actor_id,s.actor_name,s.event_type,s.activity_type,s.session_id,
    case when s.event_type in ('activity_saved','gps_finished') then
      coalesce(s.base_title,s.activity_type,'Активность')||' · Баллы: '||s.base_points::text||
      case when s.series_bonus>0 then ' + '||s.series_bonus::text else '' end||
      case when s.gps_points>0 then ' + '||s.gps_points::text||' GPS' else '' end||
      case when s.streak_day>=2 then ' · Серия '||s.streak_day||' из 6' else '' end
    else s.base_title end,
    case when s.event_type in ('activity_saved','gps_finished') then
      (coalesce(s.payload,'{}'::jsonb)-'activity_date')||
      case when s.event_day is not null then jsonb_build_object('activity_date',s.event_day) else '{}'::jsonb end||
      jsonb_build_object('base_points',s.base_points,'series_bonus',s.series_bonus,'series_day',s.streak_day,'gps_bonus',s.gps_points,'points',s.base_points+s.series_bonus+s.gps_points)
    else s.payload end,s.created_at
 from scored s order by s.created_at desc,s.id desc;
$$;

CREATE OR REPLACE FUNCTION public.member_point_events(p_user_id uuid, p_limit integer DEFAULT 10)
 RETURNS TABLE(event_date date, delta integer, reason text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r record; h record; v_start date:=public.forma_season_start(current_date); v_end date:=current_date;
  v_streak integer:=0; v_prev date:=null; v_recovery date:=null; v_anchor date:=null;
  v_gap integer:=0; v_sport_balance integer:=0; v_penalty integer:=0; v_applied integer:=0;
  v_streak_bonus integer:=0; v_order bigint:=0; v_events jsonb:='[]'::jsonb; v_recovery_activity boolean:=false;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if p_user_id<>auth.uid() and not private.forma_feed_visible(p_user_id) then return; end if;
  for r in select a.* from public.forma_active_days(p_user_id,'-infinity'::date,v_end) a order by a.event_date loop
    v_recovery_activity:=false;
    if v_recovery is not null and r.event_date=v_recovery then
      v_recovery_activity:=true;v_recovery:=null;v_prev:=null;v_streak:=0;v_anchor:=r.event_date;
    else
      if v_recovery is not null and r.event_date>v_recovery then
        v_anchor:=v_recovery;v_recovery:=null;v_prev:=null;v_streak:=0;
      end if;
      if v_anchor is not null then
        v_gap:=r.event_date-v_anchor;v_penalty:=greatest(v_gap-4,0);v_applied:=least(v_sport_balance,v_penalty);
        if v_applied>0 then
          v_sport_balance:=v_sport_balance-v_applied;v_order:=v_order+1;
          v_events:=v_events||jsonb_build_array(jsonb_build_object('event_date',r.event_date,'delta',-v_applied,'reason','Пауза после трёх дней без активности','ord',v_order));
        end if;
      end if;
      if v_prev is not null and r.event_date=v_prev+1 then v_streak:=v_streak+1; else v_streak:=1; end if;
      v_prev:=r.event_date;v_anchor:=r.event_date;
    end if;

    if r.event_date<v_start then
      if not v_recovery_activity and v_streak=6 then v_recovery:=r.event_date+1;v_anchor:=v_recovery;v_prev:=null;v_streak:=0; end if;
      continue;
    end if;
    v_order:=v_order+1;
    v_events:=v_events||jsonb_build_array(jsonb_build_object(
      'event_date',r.event_date,'delta',5,
      'reason',case when v_recovery_activity then coalesce(r.label,'Активный день')||' · день восстановления' else coalesce(r.label,'Активный день') end,
      'ord',v_order
    ));
    v_sport_balance:=v_sport_balance+5;

    if not v_recovery_activity then
      v_streak_bonus:=greatest(v_streak-1,0);
      if v_streak_bonus>0 then
        v_order:=v_order+1;
        v_events:=v_events||jsonb_build_array(jsonb_build_object('event_date',r.event_date,'delta',v_streak_bonus,'reason','Серия: день '||v_streak||' из 6','ord',v_order));
        v_sport_balance:=v_sport_balance+v_streak_bonus;
      end if;
      if v_streak=6 then v_recovery:=r.event_date+1;v_anchor:=v_recovery;v_prev:=null;v_streak:=0; end if;
    end if;

    if coalesce(r.gps_bonus,0)>0 then
      v_order:=v_order+1;
      v_events:=v_events||jsonb_build_array(jsonb_build_object('event_date',r.event_date,'delta',r.gps_bonus,'reason','GPS-вело более 100 км · средняя ≤50 км/ч','ord',v_order));
      v_sport_balance:=v_sport_balance+r.gps_bonus;
    end if;
  end loop;

  if coalesce(v_recovery,v_anchor) is not null then
    v_penalty:=greatest((v_end-coalesce(v_recovery,v_anchor))-3,0);v_applied:=least(v_sport_balance,v_penalty);
    if v_applied>0 then
      v_order:=v_order+1;
      v_events:=v_events||jsonb_build_array(jsonb_build_object('event_date',v_end,'delta',-v_applied,'reason','Нет активности более трёх дней','ord',v_order));
    end if;
  end if;

  for h in select he.event_date,he.id,he.is_bonus from public.hookah_events he where he.user_id=p_user_id and he.event_date between v_start and v_end order by he.event_date,he.id
  loop
    v_order:=v_order+1;
    v_events:=v_events||jsonb_build_array(jsonb_build_object(
      'event_date',h.event_date,'delta',case when h.is_bonus then 0 else -2 end,
      'reason',case when h.is_bonus then 'Бонусный кальян · 0 баллов' else 'Вредная привычка' end,'ord',v_order));
  end loop;

  return query select (e->>'event_date')::date,(e->>'delta')::integer,e->>'reason'
  from jsonb_array_elements(v_events)e
  order by (e->>'event_date')::date desc,(e->>'ord')::bigint desc
  limit greatest(1,least(coalesce(p_limit,10),50));
end;
$function$
;

CREATE OR REPLACE FUNCTION public.feed_unread_count()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_last timestamptz;
  v_new boolean:=true; v_gps boolean:=true; v_activity boolean:=true;
  v_count integer;
begin
  if auth.uid() is null then return 0; end if;
  select last_seen_at into v_last from public.feed_user_state where user_id=auth.uid();
  if v_last is null then v_last:=now()-interval '7 days'; end if;
  select inapp_new_user,inapp_gps,inapp_activity into v_new,v_gps,v_activity
  from public.notification_settings where user_id=auth.uid();
  v_new:=coalesce(v_new,true);v_gps:=coalesce(v_gps,true);v_activity:=coalesce(v_activity,true);
  select count(*)::integer into v_count
  from public.feed_events e
  where e.created_at>v_last and e.actor_id<>auth.uid() and private.forma_feed_visible(e.actor_id)
    and (e.activity_type is distinct from 'steps' or exists(select 1 from public.daily_steps d where d.user_id=e.actor_id and d.steps>=15000 and private.forma_step_feed_id(d.user_id,d.date)=e.id))
    and (
      (e.event_type='new_user' and v_new)
      or (e.event_type in ('gps_started','gps_finished') and v_gps)
      or (e.event_type='activity_saved' and v_activity)
    );
  return coalesce(v_count,0);
end;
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
    and (s.user_id=auth.uid() or private.forma_feed_visible(s.user_id))
    and s.confirmed = true
    and coalesce(s.rating_eligible,true) = true
  order by s.user_id,s.date desc,s.created_at desc;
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
  if auth.uid() is not null and auth.uid()<>p_user_id and not private.forma_feed_visible(p_user_id) then return null; end if;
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
