begin;
-- Keep the existing RPC signature, permissions, and server receipt timestamp.
-- The activity date in payload is allowed only from the event's same-actor session.
-- This also corrects the dates shown for existing delayed events without rewriting history.
create or replace function public.feed_recent(p_limit integer default 80)
returns table(id uuid, actor_id uuid, actor_name text, event_type text, activity_type text,
              session_id uuid, title text, payload jsonb, created_at timestamptz)
language sql
security definer
set search_path = ''
as $function$
  select e.id,e.actor_id,e.actor_name,e.event_type,e.activity_type,e.session_id,
    case when e.event_type = 'activity_saved' and e.activity_type = 'gym' then
      case when s.coach_plan_id is null then 'Тренировка'
           else private.forma_coach_feed_title(cp.title) end
    else e.title end,
    case when e.event_type='activity_saved' then
      (coalesce(e.payload,'{}'::jsonb) - 'activity_date') ||
        case when s.date is not null then jsonb_build_object('activity_date',s.date)
             else '{}'::jsonb end
      else e.payload end,
    e.created_at
  from (
    select fe.*, p.name as actor_name
    from public.feed_events fe join public.profiles p on p.id=fe.actor_id
    where auth.uid() is not null
    order by fe.created_at desc
    limit greatest(1,least(coalesce(p_limit,80),200))
  ) e
  left join public.sessions s
    on e.event_type='activity_saved' and s.id=e.session_id
   and s.user_id=e.actor_id and s.type=e.activity_type
  left join public.coach_workout_plans cp
    on cp.id=s.coach_plan_id and cp.user_id=s.user_id and s.type='gym'
  order by e.created_at desc;
$function$;
revoke all on function public.feed_recent(integer) from PUBLIC, anon;
grant execute on function public.feed_recent(integer) to authenticated, service_role;
commit;
