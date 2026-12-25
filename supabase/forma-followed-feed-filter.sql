CREATE OR REPLACE FUNCTION private.forma_feed_recent_internal(p_limit integer, p_scope_followed boolean)
 RETURNS TABLE(id uuid, actor_id uuid, actor_name text, event_type text, activity_type text, session_id uuid, title text, payload jsonb, created_at timestamp with time zone)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 with visible_profiles as materialized (
   select p.id,p.name from public.profiles p where auth.uid() is not null and private.forma_feed_visible(p.id)
      and (not p_scope_followed or exists(select 1 from private.forma_follow_preferences fp where fp.follower_id=auth.uid() and fp.followed_id=p.id and fp.enabled))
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
$function$
;

revoke all on function private.forma_feed_recent_internal(integer,boolean) from public,anon,authenticated;
create or replace function public.feed_recent(p_limit integer default 80)
returns table(id uuid, actor_id uuid, actor_name text, event_type text, activity_type text, session_id uuid, title text, payload jsonb, created_at timestamptz)
language sql security definer set search_path='' as $$select * from private.forma_feed_recent_internal(p_limit,false);$$;
create or replace function public.forma_followed_feed_recent(p_limit integer default 30)
returns table(id uuid, actor_id uuid, actor_name text, event_type text, activity_type text, session_id uuid, title text, payload jsonb, created_at timestamptz)
language sql security definer set search_path='' as $$select * from private.forma_feed_recent_internal(p_limit,true);$$;
revoke all on function public.forma_followed_feed_recent(integer) from public,anon;
grant execute on function public.forma_followed_feed_recent(integer) to authenticated,service_role;
