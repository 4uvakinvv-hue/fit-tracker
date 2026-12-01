-- Existing FORMA plans have structured repetitions and failure flags.
-- Accept only signatures matching the agreed FORMA block prescriptions.
create function private.forma100_prescribed_block(p_exercises jsonb)
returns text language sql immutable set search_path = '' as $$
with rows as (
  select replace(replace(replace(e->>'reps','–','-'),'—','-'),' ','') as reps,
    e->'trainToFailure' as failure
  from jsonb_array_elements(case when jsonb_typeof(p_exercises)='array' then p_exercises else '[]'::jsonb end) e
), stats as (
  select count(*)>=3 as enough, array_agg(distinct reps) as ranges,
    bool_and(failure is not distinct from 'false'::jsonb) as no_failure,
    bool_or(failure='true'::jsonb) as some_failure,
    bool_and(coalesce(jsonb_typeof(failure)='boolean',false)) as flags_known
  from rows
)
select case
  when enough and flags_known and no_failure and ranges @> array['10-12','12-15']
    and ranges <@ array['10-12','12-15'] then 'light'
  when enough and flags_known and some_failure and ranges @> array['8-10','10-12']
    and ranges <@ array['8-10','10-12','12-15'] then 'medium'
  when enough and flags_known and some_failure and ranges @> array['6-8','8-10']
    and ranges <@ array['6-8','8-10','12-15'] then 'heavy'
end from stats
$$;

create or replace function private.forma100_cycle_timeline(p_user uuid, p_today date)
returns jsonb language sql stable set search_path = '' as $$
  with workouts as (
    select s.date,s.created_at,s.id,coalesce(b.block,private.forma100_prescribed_block(p.exercises)) as block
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

create function private.forma100_night_context(p_user uuid)
returns jsonb language sql stable set search_path = '' as $$
with clock as (select (now() at time zone 'Europe/Moscow')::date as today)
select jsonb_build_object(
  'day',c.today,'report',to_jsonb(r)-'user_id','settings',(select settings from public.forma100_settings where user_id=p_user),
  'kcal',private.forma100_goal(p_user,c.today),
  'cycle',private.forma100_cycle_timeline(p_user,c.today),
  'habits',(select jsonb_object_agg(day,observation) from public.forma100_habit_days where user_id=p_user and day between c.today-14 and c.today-1),
  'scheduledEvents',(select jsonb_agg(jsonb_build_object('date',event_day,'note',note) order by event_day)
    from private.forma100_coach_memory where user_id=p_user and kind='event' and event_day between c.today-1 and c.today+3),
  'previousComments',(select jsonb_agg(jsonb_build_object('day',t.report_day,'comment',t.curator_text,'group',t.comments) order by t.report_day)
    from (select x.report_day,x.curator_text,
      (select jsonb_agg(jsonb_build_object('id',e->'id','coach',e->'coach','dialogue',e->'dialogue'))
        from jsonb_array_elements(x.participants) e) comments
      from public.forma100_daily_reports x where x.user_id=p_user and x.report_day<r.report_day
      order by x.report_day desc limit 7) t),
  'targetProposal',(select jsonb_build_object('kcal',proposed,'reason',rationale) from public.forma100_targets
    where user_id=p_user and status='pending' order by checkpoint desc limit 1)
)
from clock c join public.forma100_daily_reports r on r.user_id=p_user and r.report_day=c.today-1
where r.curator_source='rules'
$$;

create function private.forma100_publish_night(p_user uuid,p_day date,p_comment text,p_people jsonb)
returns boolean language plpgsql set search_path = '' as $$
declare changed integer;
begin
  if p_comment is null or length(btrim(p_comment)) not between 1 and 1800
    or jsonb_typeof(p_people) is distinct from 'array' or jsonb_array_length(p_people)<>9 then
    raise exception 'Invalid night report';
  end if;
  if exists(select 1 from jsonb_array_elements(p_people) with ordinality v(entry,ordinal)
    where (entry->>'id') is distinct from (ordinal-1)::text
       or length(coalesce(btrim(entry->>'coach'),'')) not between 1 and 350
       or length(coalesce(btrim(entry->>'dialogue'),''))>350) then raise exception 'Invalid participant comments'; end if;
  update public.forma100_daily_reports r
  set curator_text=btrim(p_comment),curator_source='chatgpt',ai_at=now(),
    participants=(select jsonb_agg(e || jsonb_build_object('coach',p_people->(ordinal::int-1)->>'coach',
      'dialogue',case when e->>'phase'='exchange' then p_people->(ordinal::int-1)->>'dialogue' end) order by ordinal)
      from jsonb_array_elements(r.participants) with ordinality a(e,ordinal))
  where r.user_id=p_user and r.report_day=p_day and r.curator_source='rules';
  get diagnostics changed=ROW_COUNT;
  return changed=1;
end $$;

-- Export contains the fictional show catalogue only, without participant account IDs,
-- user conversations, personal comments, device identifiers or programme facts.
create function private.forma100_export_stories(p_user uuid)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('episode',program_day,'fictional',true,'cast',participants)
    order by program_day),'[]'::jsonb)
  from public.forma100_daily_reports where user_id=p_user
$$;

revoke all on function private.forma100_prescribed_block(jsonb),private.forma100_night_context(uuid),
  private.forma100_publish_night(uuid,date,text,jsonb),private.forma100_export_stories(uuid) from public,anon,authenticated;

create or replace function private.forma100_review(p_user uuid,p_day date,p_start date)
returns jsonb language sql stable set search_path = '' as $$
with calendar as (
  select p_day-i as day, i, private.forma100_goal(p_user,p_day-i) as kcal
  from generate_series(1,14) i
), facts as (
  select s.i,s.kcal,
    case when jsonb_typeof(h.observation->'weight')='number'
      and (h.observation->>'weight')::numeric between 1 and 500 then (h.observation->>'weight')::numeric end as weight,
    h.observation->>'complete'='true' and h.observation->>'context'='normal' as regular,
    h.observation->'kcal' as consumed,
    h.observation->'protein' as protein,
    h.observation->'fat' as fat,
    h.observation->'carbs' as carbs,
    case c.cycle when 'heavy' then 35 when 'medium' then 30 when 'light' then 25 end as p
  from calendar s
  left join public.forma100_habit_days h on h.user_id=p_user and h.day=s.day
  left join lateral (
    select coalesce(b.block,private.forma100_prescribed_block(w.exercises)) as cycle
    from public.sessions t left join public.coach_workout_plans w on w.id=t.coach_plan_id and w.user_id=t.user_id
    left join private.forma100_plan_blocks b on b.plan_id=w.id
    where t.user_id=p_user and t.type='gym' and t.confirmed and t.date<s.day
    order by t.date desc,t.created_at desc,t.id desc limit 1
  ) c on true
), aggregates as (
  select count(weight) filter(where i<=7) as new_count, count(weight) filter(where i>7) as old_count,
    avg(weight) filter(where i<=7) as new_avg, avg(weight) filter(where i>7) as old_avg,
    count(*) filter(where regular and p is not null
      and case when jsonb_typeof(consumed)='number' and jsonb_typeof(protein)='number'
        and jsonb_typeof(fat)='number' and jsonb_typeof(carbs)='number' then
        abs(consumed::numeric-kcal)<=kcal*0.1
        and abs(protein::numeric-kcal*p/400.0)<=kcal*p/4000.0
        and abs(fat::numeric-kcal*30/900.0)<=kcal*30/9000.0
        and abs(carbs::numeric-kcal*(70-p)/400.0)<=kcal*(70-p)/4000.0 end) as compliant
  from facts
)
select jsonb_build_object('newCount',new_count,'oldCount',old_count,'compliantDays',compliant,
  'status',case when new_count<5 or old_count<5 or compliant<14 then 'insufficient'
    when abs(old_avg-new_avg)>1.5 then 'review_fluid'
    when round((old_avg-new_avg)*1000)>400 then 'maintain' else 'candidate' end,
  'percent',case when new_count>=5 and old_count>=5 and compliant=14 and abs(old_avg-new_avg)<=1.5 then
    case when round((old_avg-new_avg)*1000)<300 then 5 when round((old_avg-new_avg)*1000)<=400 then 2.5 else 0 end end)
from aggregates
where p_day-p_start+1=15 or (p_day-p_start+1 between 28 and 98 and (p_day-p_start+1)%14=0)
$$;
