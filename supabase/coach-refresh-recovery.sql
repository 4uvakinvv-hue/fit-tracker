
create function private.forma_can_complete_coach_plan(p_saved uuid,p_current public.coach_workout_plans)
returns boolean language sql stable set search_path='' as $$
 select p_saved=p_current.id or (p_current.status='published' and p_current.scheduled_date is not null and exists (
   select 1 from public.coach_workout_plans old
   where old.id=p_saved and old.user_id=p_current.user_id and old.status='archived'
     and old.title=p_current.title and old.scheduled_date=p_current.scheduled_date
     and old.created_at<p_current.created_at
 ))
$$;
revoke all on function private.forma_can_complete_coach_plan(uuid,public.coach_workout_plans) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.forma_publish_cycle_successor(session_row public.sessions)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 cfg private.coach_instant_cycles%rowtype;
 parent public.coach_workout_plans%rowtype;
 next_slot jsonb;
 exercises jsonb;
 source_pos integer;
 phase text;
 flags text;
BEGIN
 IF session_row.type<>'gym' OR NOT coalesce(session_row.confirmed,false) OR session_row.coach_plan_id IS NULL THEN RETURN; END IF;
 SELECT * INTO cfg FROM private.coach_instant_cycles WHERE user_id=session_row.user_id;
 IF NOT FOUND OR NOT EXISTS (
   SELECT 1 FROM private.coach_program_rules r
   WHERE r.user_id=cfg.user_id AND md5(r.rules)=cfg.rules_hash
 ) THEN RETURN; END IF;
 IF NOT EXISTS (
   SELECT 1 FROM public.coach_memberships m WHERE m.user_id=cfg.user_id
   AND m.status='active' AND (m.access_until IS NULL OR m.access_until>now())
 ) THEN RETURN; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(cfg.user_id::text,0));
 SELECT * INTO parent FROM public.coach_workout_plans
 WHERE user_id=cfg.user_id AND status='published' ORDER BY created_at DESC,id DESC LIMIT 1;
 IF parent.id IS NULL OR NOT coalesce(private.forma_can_complete_coach_plan(session_row.coach_plan_id,parent),false) THEN RETURN; END IF;
 IF EXISTS (SELECT 1 FROM public.coach_workout_plans WHERE source_session_id=session_row.id) THEN RETURN; END IF;

 SELECT concat_ws(' ',session_row.coach_feedback,string_agg(concat_ws(' ',r->>'comment',r->>'userWishes',
    (SELECT string_agg(a->>'comment',' ') FROM jsonb_array_elements(
     CASE WHEN jsonb_typeof(r->'approaches')='array' THEN r->'approaches' ELSE '[]' END) a)),' '))
 INTO flags FROM jsonb_array_elements(coalesce(session_row.base_rows,'[]')||coalesce(session_row.extra_rows,'[]')) r;
 IF private.forma_progression_stop(flags) OR coalesce(session_row.coach_feedback,'') ~* '\mдобавить\M' THEN RETURN; END IF;

 SELECT ord::int INTO source_pos FROM jsonb_array_elements(cfg.slots) WITH ORDINALITY s(slot,ord)
 WHERE slot->>'title'=parent.title;
 IF source_pos IS NULL THEN RETURN; END IF;
 next_slot:=cfg.slots->(source_pos % jsonb_array_length(cfg.slots));
 phase:=private.forma_progression_phase(next_slot->>'title');

 SELECT jsonb_agg(private.forma_progression_next(exercise,
     CASE WHEN private.forma_progression_stop(fact.feedback) THEN NULL ELSE fact.row END,
     phase,coalesce(fact.plan_sets,
       CASE WHEN exercise->>'sets' ~ '^[1-9][0-9]?$' THEN (exercise->>'sets')::int END),
     NOT EXISTS (SELECT 1 FROM private.coach_load_preferences pref WHERE pref.user_id=cfg.user_id AND pref.auto_progress IS FALSE)) ORDER BY ord)
 INTO exercises
 FROM jsonb_array_elements(next_slot->'exercises') WITH ORDINALITY items(exercise,ord)
 LEFT JOIN LATERAL (
   SELECT r AS row,
          CASE WHEN pe->>'sets' ~ '^[1-9][0-9]?$' THEN (pe->>'sets')::int END AS plan_sets,
          s.coach_feedback AS feedback
   FROM public.sessions s
   JOIN public.coach_workout_plans p ON p.id=s.coach_plan_id AND p.user_id=s.user_id
   CROSS JOIN LATERAL jsonb_array_elements(coalesce(s.base_rows,'[]')||coalesce(s.extra_rows,'[]')) r
   LEFT JOIN LATERAL (
     SELECT x AS pe FROM jsonb_array_elements(p.exercises) x
     WHERE lower(btrim(x->>'exercise'))=lower(btrim(exercise->>'exercise')) LIMIT 1
   ) planned ON true
   WHERE s.user_id=cfg.user_id AND s.type='gym' AND s.confirmed AND s.date<=session_row.date
     AND s.created_at<=session_row.created_at
     AND private.forma_progression_phase(p.title)=phase
     AND private.forma_progression_slot_key(p.title)=private.forma_progression_slot_key(next_slot->>'title')
     AND lower(btrim(r->>'exercise'))=lower(btrim(exercise->>'exercise'))
   ORDER BY s.date DESC,s.created_at DESC,s.id DESC LIMIT 1
 ) fact ON true;
 IF exercises IS NULL THEN RETURN; END IF;
 IF cfg.phase_load_floor THEN
   exercises:=private.forma_phase_load_order(cfg.user_id,next_slot->>'title',session_row.date,exercises);
 END IF;

 INSERT INTO public.coach_workout_plans(user_id,title,scheduled_date,notes,status,exercises,source_session_id,created_at)
 VALUES(cfg.user_id,next_slot->>'title',session_row.date+2,
   concat('[',cfg.marker,' day=',source_pos % jsonb_array_length(cfg.slots)+1,'] ',
     next_slot->>'notes',
     CASE WHEN nullif(session_row.coach_feedback,'') IS NOT NULL THEN
       E'\nПожелания из сохранённой тренировки: '||left(session_row.coach_feedback,1000) END),
   'published',exercises,session_row.id,clock_timestamp())
 ON CONFLICT DO NOTHING;
END
$function$;
create function public.refresh_my_coach_plan()
returns text language plpgsql security definer set search_path='' as $$
declare
 member_id uuid:=auth.uid();
 current_plan public.coach_workout_plans%rowtype;
 completed public.sessions%rowtype;
begin
 if member_id is null then raise insufficient_privilege; end if;
 if not exists (
   select 1 from private.coach_instant_cycles c
   join public.coach_memberships m on m.user_id=c.user_id
   where c.user_id=member_id and m.status='active' and (m.access_until is null or m.access_until>now())
 ) then return 'unchanged'; end if;
 perform pg_advisory_xact_lock(hashtextextended(member_id::text,0));
 select * into current_plan from public.coach_workout_plans
 where user_id=member_id and status='published' order by created_at desc,id desc limit 1;
 if not found then return 'unchanged'; end if;
 select * into completed from public.sessions s
 where s.user_id=member_id and s.type='gym' and s.confirmed and s.coach_plan_id is not null
   and private.forma_can_complete_coach_plan(s.coach_plan_id,current_plan)
 order by s.date desc,s.created_at desc,s.id desc limit 1;
 if not found then return 'unchanged'; end if;
 perform private.forma_publish_cycle_successor(completed);
 if exists (select 1 from public.coach_workout_plans where user_id=member_id and source_session_id=completed.id and status='published' and created_at>=current_plan.created_at and id<>current_plan.id) then return 'published'; end if;
 return 'pending_review';
end;
$$;
revoke all on function public.refresh_my_coach_plan() from public,anon;
grant execute on function public.refresh_my_coach_plan() to authenticated;
