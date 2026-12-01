-- A late FatSecret snapshot allows one new AI publication on the same report.
alter table public.forma100_daily_reports add column ai_input_status text
  check (ai_input_status in ('available','missing','stale'));

create or replace function private.forma100_night_context(p_user uuid)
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
   or (r.ai_input_status='stale' and r.input_status<>'stale')
$$;

create function private.forma100_publish_night(p_user uuid,p_day date,p_input_status text,p_comment text,p_people jsonb)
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
  set curator_text=btrim(p_comment),curator_source='chatgpt',ai_at=now(),ai_input_status=r.input_status,
    participants=(select jsonb_agg(e || jsonb_build_object('coach',p_people->(ordinal::int-1)->>'coach',
      'dialogue',case when e->>'phase'='exchange' then p_people->(ordinal::int-1)->>'dialogue' end) order by ordinal)
      from jsonb_array_elements(r.participants) with ordinality a(e,ordinal))
  where r.user_id=p_user and r.report_day=p_day and r.input_status=p_input_status
    and (r.curator_source='rules' or (r.ai_input_status='stale' and r.input_status<>'stale'));
  get diagnostics changed=ROW_COUNT;
  return changed=1;
end $$;

revoke all on function private.forma100_publish_night(uuid,date,text,text,jsonb) from public,anon,authenticated;
drop function private.forma100_publish_night(uuid,date,text,jsonb);
