-- The phase load floor is opt-in. Provision account configuration privately.

alter table private.coach_instant_cycles add column phase_load_floor boolean not null default false;

create function private.forma_phase_load_order(p_user uuid,p_title text,p_day date,p_items jsonb)
returns jsonb language sql stable set search_path='' as $rule$
with context as (
 select private.forma_progression_phase(p_title) phase,private.forma_progression_slot_key(p_title) slot
), matched as (
 select i.item,i.ord,c.phase,h.fact,
 private.forma_progression_number(i.item->>'weight') candidate,
 private.forma_progression_number(h.fact->>'weight') preceding,
 private.forma_progression_number(h.fact->>'reps') previous_reps
 from jsonb_array_elements(p_items) with ordinality i(item,ord)
 cross join context c
 left join lateral (
   select r fact
   from public.sessions s
   join public.coach_workout_plans p on p.id=s.coach_plan_id and p.user_id=s.user_id
   cross join lateral jsonb_array_elements(coalesce(s.base_rows,'[]')||coalesce(s.extra_rows,'[]')) r
   where s.user_id=p_user and s.type='gym' and s.confirmed and s.date<=p_day
     and private.forma_progression_slot_key(p.title)=c.slot
     and private.forma_progression_phase(p.title)=case c.phase when 'heavy' then 'medium' when 'medium' then 'light' when 'light' then 'heavy' end
     and lower(btrim(r->>'exercise'))=lower(btrim(i.item->>'exercise'))
     and coalesce(r->>'weightBasis',i.item->>'weightBasis','')=coalesce(i.item->>'weightBasis',r->>'weightBasis','')
     and private.forma_progression_number(r->>'weight')>0
     and not private.forma_progression_stop(concat_ws(' ',s.coach_feedback,r->>'comment'))
     and coalesce(r->>'comment','') !~* '\m(вместо|заменил|скотта|другой|другом)\M'
   order by s.date desc,s.created_at desc,s.id desc limit 1
 ) h on true
), adjusted as (
 select *,greatest(floor(previous_reps)::int+1,substring(item->>'reps' from '^[0-9]+')::int) as new_reps
 from matched
)
select coalesce(jsonb_agg(case
 when preceding is null or candidate=0 or item->>'exercise' ilike 'Гиперэкстензия%без дополнительного веса%' then item
 when phase='light' then item||jsonb_build_object('weight',round(preceding*0.8,2),
   'comment',concat_ws(' ',nullif(item->>'comment',''),'Вес около 80% последнего тяжёлого факта.'))
 when phase='heavy' and coalesce(candidate,0)<=preceding and previous_reps is not null then
   item||jsonb_build_object('weight',preceding,'reps',new_reps::text,'startReps',new_reps,
   'comment',concat_ws(' ',nullif(item->>'comment',''),'Вес сохранён на уровне среднего блока, цель повторений повышена.'))
 when coalesce(candidate,0)<preceding then item||jsonb_build_object('weight',preceding)
 else item end order by ord),'[]'::jsonb) from adjusted
$rule$;
revoke all on function private.forma_phase_load_order(uuid,text,date,jsonb) from public, anon, authenticated;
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
 IF parent.id IS DISTINCT FROM session_row.coach_plan_id THEN RETURN; END IF;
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
