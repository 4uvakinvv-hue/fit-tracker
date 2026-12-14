-- 2026-12-14. Shared double progression. No reads/writes from the calculation helper.
CREATE OR REPLACE FUNCTION private.forma_progression_number(p_value text)
RETURNS numeric LANGUAGE sql IMMUTABLE STRICT SET search_path=''
AS $f$
  SELECT CASE WHEN btrim(p_value) ~ '^[0-9]{1,4}([.,][0-9]{1,3})?$'
              THEN replace(btrim(p_value),',','.')::numeric END
$f$;

CREATE OR REPLACE FUNCTION private.forma_progression_phase(p_title text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=''
AS $f$
  SELECT CASE
    WHEN coalesce(p_title,'') ~* '(постоянн(ый|ом|ого)[[:space:]]+режим|без[[:space:]]+периодизац)' THEN 'medium'
    WHEN coalesce(p_title,'') ~* '(тяж[её]л[а-яё]*[[:space:]]+(блок|недел|день)|\mheavy\M)' THEN 'heavy'
    WHEN coalesce(p_title,'') ~* '(л[её]гк[а-яё]*[[:space:]]+(блок|недел|день)|\mlight\M)' THEN 'light'
    ELSE 'medium'
  END
$f$;

CREATE OR REPLACE FUNCTION private.forma_progression_slot_key(p_title text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path=''
AS $f$
  SELECT btrim(regexp_replace(lower(p_title),
    '\s*[·|]\s*(л[её]гк[а-яё]*|средн[а-яё]*|тяж[её]л[а-яё]*|light|medium|heavy)(\s+[^·|]*)?(\s*[·|].*)?$',''))
$f$;

CREATE OR REPLACE FUNCTION private.forma_progression_stop(p_flags text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $f$
  SELECT coalesce(p_flags,'') ~* '\m(бол[ьи]|болит|болело|травм[ауы]|прострел|онемение|головокружение|беременность|убрать|заменить|переставить|отменить)\M'
$f$;

CREATE OR REPLACE FUNCTION private.forma_progression_next(p_item jsonb, p_fact jsonb, p_phase text, p_expected_sets integer, p_enabled boolean)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path=''
AS $f$
DECLARE
  ex text:=lower(btrim(coalesce(p_item->>'exercise','')));
  phase text:=CASE WHEN p_phase IN ('heavy','light') THEN p_phase ELSE 'medium' END;
  is_base boolean;
  lo int; hi int; target int; set_count int;
  w numeric; rep numeric; step_kg numeric; next_w numeric;
  same_weights boolean; valid_approaches boolean;
  note text; fact_note text:=coalesce(p_fact->>'comment','');
  existing_note text:=split_part(coalesce(p_item->>'comment',''),E'\nПрогрессия FORMA:',1);
BEGIN
  is_base:=CASE
    WHEN p_item->>'progressionClass'='base' THEN true
    WHEN p_item->>'progressionClass'='isolation' THEN false
    ELSE ex ~ '^(жим(?![[:space:]]+на[[:space:]]+носки)|тяга(?![[:space:]]+каната[[:space:]]+к[[:space:]]+лицу)|вертикальная тяга|горизонтальная тяга|румынская тяга|становая тяга|присед|выпад|подтягиван|отжиман|обратные отжимания|bench press|leg press|barbell row|dumbbell press|squat|lunge|deadlift|pull.?up)'
      AND ex !~ '(пуловер|прямыми руками|канат[а]?[[:space:]]+к[[:space:]]+лицу)'
    END;
  lo:=CASE phase WHEN 'heavy' THEN 5 WHEN 'light' THEN 10 ELSE 8 END + CASE WHEN is_base THEN 0 ELSE 2 END;
  hi:=lo+2;
  target:=lo;
  next_w:=private.forma_progression_number(p_item->>'weight');

  IF jsonb_typeof(p_fact)='object'
     AND lower(btrim(coalesce(p_fact->>'exercise','')))=ex AND ex<>''
     AND coalesce(nullif(p_fact->>'weightBasis',''),'total')=coalesce(nullif(p_item->>'weightBasis',''),'total')
     AND fact_note !~* '(\mвместо\M|друг(ой|ом|ая|им)[[:space:]]+(тренаж|снаряд|блок|вариант)|заменил|заменила|на другом)'
  THEN
    IF jsonb_typeof(p_fact->'approaches')='array' THEN
      SELECT count(*)::int,min(ww),min(rr),
             count(*)>0 AND count(ww)=count(*) AND min(ww)=max(ww),
             count(*)>0 AND count(rr)=count(*) AND coalesce(bool_and(rr BETWEEN 1 AND 999
                 AND coalesce(a->>'comment','') !~* '(тяжел|тяжёл|рывк|не получ|наруш|бол|бросил)'),false)
      INTO set_count,w,rep,same_weights,valid_approaches
      FROM jsonb_array_elements(p_fact->'approaches') a
      CROSS JOIN LATERAL (SELECT private.forma_progression_number(a->>'weight') ww,
                                 private.forma_progression_number(a->>'reps') rr) q;
      IF NOT same_weights OR NOT valid_approaches THEN
        w:=NULL;rep:=NULL;
        note:='Разные веса или неполный факт по подходам: вес автоматически не повышен.';
      END IF;
    ELSE
      set_count:=CASE WHEN p_fact->>'sets' ~ '^[1-9][0-9]?$' THEN (p_fact->>'sets')::int END;
      w:=private.forma_progression_number(p_fact->>'weight');
      rep:=private.forma_progression_number(p_fact->>'reps');
    END IF;

    IF w IS NOT NULL AND rep BETWEEN 1 AND 999 AND set_count>0 THEN
      next_w:=w;
      step_kg:=CASE
        WHEN ex ~ '(гравитрон|gravitron|assisted)' THEN NULL
        WHEN p_item->>'progressionEquipment'='leg_press' OR ex ~ '(жим ногами|жим платформ(ы|ой|у|е)|leg[[:space:]-]+press)' THEN CASE WHEN w<300 THEN 20 ELSE 10 END
        WHEN p_item->>'progressionEquipment'='dumbbell' OR ex ~ '(гантел|dumbbell)' THEN 2
        WHEN p_item->>'progressionEquipment'='cable' OR ex ~ '(блок[аеоуи]?\M|кроссовер|\mcable\M)' THEN 4
        WHEN p_item->>'progressionEquipment'='barbell' OR ex ~ '(штанг|гриф|\mсмит|barbell)' THEN 5
      END;
      IF p_enabled IS NOT TRUE OR p_expected_sets IS NULL OR set_count<p_expected_sets OR rep<lo
        OR private.forma_progression_stop(fact_note)
        OR regexp_replace(fact_note,'не[[:space:]]+тяжело','','gi')
          ~* '(тяжело|слишком[[:space:]]+тяж|сложно|не[[:space:]]+получ|рывк|нарушен|нарушилась|не[[:space:]]+могу|не[[:space:]]+дожал|устал)'
      THEN
        target:=CASE WHEN p_enabled IS NOT TRUE THEN greatest(lo,least(hi,floor(rep)::int)) ELSE lo END;
        note:='Вес не повышен: нет основания увеличивать нагрузку по сохранённому факту.';
      ELSIF rep>=hi AND w>0 AND step_kg>0 THEN
        next_w:=w+step_kg;
        target:=lo;
        note:=format('Верх диапазона выполнен (%s): %s + %s кг, цель %s повторений.',rep,w,step_kg,lo);
      ELSIF rep>=hi THEN
        target:=hi;
        note:='Верх диапазона выполнен. Без подтверждённой ступени оборудования вес не повышен.';
      ELSE
        target:=least(hi,floor(rep)::int+1);
        note:=format('Вес без изменений, цель %s повторений (+1 к выполненным).',target);
      END IF;
    END IF;
  END IF;
  RETURN p_item||jsonb_build_object('reps',lo::text||'–'||hi::text,'startReps',target,'weight',next_w,
    'progressionPhase',phase,'comment',left(concat_ws(E'\n',nullif(existing_note,''),
     'Прогрессия FORMA: '||coalesce(note,'Нет сопоставимого результата, новую нагрузку не назначаю.')),2200));
END
$f$;

REVOKE ALL ON FUNCTION private.forma_progression_number(text),
 private.forma_progression_phase(text),private.forma_progression_slot_key(text),
 private.forma_progression_stop(text),private.forma_progression_next(jsonb,jsonb,text,integer,boolean)
 FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION private.forma_publish_cycle_successor(session_row public.sessions)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $f$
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

 INSERT INTO public.coach_workout_plans(user_id,title,scheduled_date,notes,status,exercises,source_session_id,created_at)
 VALUES(cfg.user_id,next_slot->>'title',session_row.date+2,
   concat('[',cfg.marker,' day=',source_pos % jsonb_array_length(cfg.slots)+1,'] ',
     next_slot->>'notes',
     CASE WHEN nullif(session_row.coach_feedback,'') IS NOT NULL THEN
       E'\nПожелания из сохранённой тренировки: '||left(session_row.coach_feedback,1000) END),
   'published',exercises,session_row.id,clock_timestamp())
 ON CONFLICT DO NOTHING;
END
$f$;

CREATE OR REPLACE FUNCTION private.forma_autopublish_next_coach_plan()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $f$
DECLARE
 parent public.coach_workout_plans%rowtype;
 user_pref private.coach_load_preferences%rowtype;
 next_exercises jsonb;
 phase text;
 flags text;
 wanted text:=left(btrim(coalesce(NEW.coach_feedback,NEW.base_rows->0->>'userWishes','')),1500);
BEGIN
 IF NEW.type<>'gym' OR NEW.coach_plan_id IS NULL OR NEW.confirmed IS DISTINCT FROM true THEN RETURN NEW; END IF;
 IF EXISTS (SELECT 1 FROM private.coach_instant_cycles WHERE user_id=NEW.user_id) THEN RETURN NEW; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.coach_memberships m
  WHERE m.user_id=NEW.user_id AND m.status='active' AND (m.access_until IS NULL OR m.access_until>now())) THEN RETURN NEW; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text,0));
 SELECT * INTO parent FROM public.coach_workout_plans
 WHERE user_id=NEW.user_id AND status='published' ORDER BY created_at DESC,id DESC LIMIT 1;
 IF parent.id IS DISTINCT FROM NEW.coach_plan_id THEN RETURN NEW; END IF;
 IF EXISTS(SELECT 1 FROM public.coach_workout_plans WHERE source_session_id=NEW.id) THEN RETURN NEW; END IF;
 SELECT * INTO user_pref FROM private.coach_load_preferences WHERE user_id=NEW.user_id;
 phase:=private.forma_progression_phase(parent.title);
 SELECT concat_ws(' ',wanted,string_agg(concat_ws(' ',r->>'comment',r->>'userWishes',
    (SELECT string_agg(a->>'comment',' ') FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(r->'approaches')='array' THEN r->'approaches' ELSE '[]' END) a)),' '))
 INTO flags FROM jsonb_array_elements(coalesce(NEW.base_rows,'[]')||coalesce(NEW.extra_rows,'[]')) r;
 IF private.forma_progression_stop(flags) THEN RETURN NEW; END IF;
 SELECT jsonb_agg(
    CASE WHEN user_pref.use_rir IS false THEN updated-'targetRir'-'rir'-'setRir' ELSE updated END
    ORDER BY ord)
 INTO next_exercises
 FROM jsonb_array_elements(parent.exercises) WITH ORDINALITY items(item,ord)
 LEFT JOIN LATERAL (
    SELECT r AS fact
    FROM jsonb_array_elements(coalesce(NEW.base_rows,'[]')||coalesce(NEW.extra_rows,'[]')) r
    WHERE lower(btrim(r->>'exercise'))=lower(btrim(item->>'exercise'))
    LIMIT 1
 ) matched ON true
 CROSS JOIN LATERAL (
    SELECT private.forma_progression_next(item,matched.fact,phase,
     CASE WHEN item->>'sets' ~ '^[1-9][0-9]?$' THEN (item->>'sets')::int END,
     user_pref.auto_progress IS DISTINCT FROM false)||jsonb_build_object('trainToFailure',false) AS updated
 ) next;
 IF next_exercises IS NULL THEN RETURN NEW; END IF;
 INSERT INTO public.coach_workout_plans(user_id,title,scheduled_date,notes,status,exercises,source_session_id)
 VALUES (NEW.user_id,parent.title,NULL,
    '[FORMA_SERVER_PROGRESSION] Цель по нагрузке рассчитана по сохранённому результату. '
    ||'У верхней границы, если все заданные подходы выполнены, прибавляется ступень снаряда; без сопоставимого факта вес не повышается. '
    ||'Пожелания: '||coalesce(nullif(wanted,''),'не указаны'),
    'published',next_exercises,NEW.id)
 ON CONFLICT DO NOTHING;
 RETURN NEW;
EXCEPTION WHEN OTHERS THEN
 RAISE WARNING 'FORMA coach progression failed for session %, SQLSTATE %', NEW.id, SQLSTATE;
 RETURN NEW;
END
$f$;

CREATE OR REPLACE FUNCTION private.forma_coach_intake_initial_plan()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  choices text[]; weights jsonb:='[]'::jsonb;
  i int; e text; sets_n int; title_n text;
begin
 if NEW.limitations='needs_review' then
   update public.coach_intakes set status='review' where user_id=NEW.user_id;
   return NEW;
 end if;
 if not exists (
   select 1 from public.coach_memberships m
   where m.user_id=NEW.user_id and m.status='active' and (m.access_until is null or m.access_until>now())
 ) then return NEW; end if;
 if exists(select 1 from public.coach_workout_plans p where p.user_id=NEW.user_id and p.status='published') then
   update public.coach_intakes set status='ready' where user_id=NEW.user_id;
   return NEW;
 end if;
 -- Start with three work sets for the pilot; beginners can reduce based on tolerance.
 sets_n:=case when NEW.experience='beginner' then 2 else 3 end;
 if NEW.goal='glutes' then
   choices:=array['Ягодичный мост в тренажёре','Жим ногами','Сгибание ног в тренажёре','Разведение ног в тренажёре','Вертикальная тяга блока к груди','Горизонтальная тяга с опорой груди','Отведение ноги назад на блоке'];

 elsif NEW.goal='hypertrophy' or NEW.goal='strength' then
   choices:=array['Жим ногами','Жим в грудном тренажёре','Вертикальная тяга блока к груди','Горизонтальная тяга с опорой груди','Махи гантелями в стороны','Сгибание рук на блоке','Разгибание рук на блоке'];

 else
   choices:=array['Жим ногами','Жим в грудном тренажёре','Тяга вертикального блока','Сгибание ног в тренажёре','Горизонтальная тяга с опорой груди','Разведение ног в тренажёре'];

 end if;
 for i in 1..array_length(choices,1) loop
   e:=choices[i];
   weights:=weights||jsonb_build_array(
      private.forma_progression_next(jsonb_build_object('exercise',e,'sets',sets_n,
         'weight',null,'trainToFailure',false,
         'comment','Первая индивидуальная тренировка: разомнись, подбери рабочий вес без отказа, не копируй чужие килограммы. Запиши выполненные подходы, повторения и вес. Техника важнее цифр; боль во время выполнения — остановить упражнение.'),NULL,'medium',sets_n,true)
   );
 end loop;
 title_n:=case NEW.goal when 'glutes' then 'Ягодицы и спина' when 'hypertrophy' then 'Набор мышц' when 'strength' then 'Возвращение силы' when 'fat_loss' then 'Силовая основа · снижение жира' else 'Общая форма' end;
 insert into private.coach_load_preferences(user_id,target_sets,use_rir,auto_progress)
 values (NEW.user_id,sets_n,false,true) on conflict(user_id) do nothing;
 insert into public.coach_workout_plans(user_id,title,scheduled_date,notes,status,exercises)
 values (NEW.user_id,'Первая тренировка · '||title_n,null,
  'Начало работы Forma с индивидуальным тренером. Тренировочная цель: '||title_n||
  '. Частота по анкете: '||NEW.sessions_per_week||' в неделю. Предпочтения: '||
  coalesce(nullif(NEW.preferences,''),'не указаны')||
  '. Разминка 5–10 минут и облегчённые подходы. НЕ ДО ОТКАЗА. Первый план предварительный; на следующем занятии нагрузка подстраивается по сохранённым результатам. Если появляются боли, недомогание, травмы или ограничения, прекрати проблемное упражнение и уточни план с квалифицированным специалистом. При чрезмерной усталости после перерыва можно выполнить меньше подходов. Рабочие веса не угаданы и подбираются индивидуально.',
  'published',weights);
 update public.coach_intakes set status='ready' where user_id=NEW.user_id;
 return NEW;
end;
$function$;

CREATE OR REPLACE FUNCTION private.forma100_prescribed_block(p_exercises jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
with rows as (
  select replace(replace(replace(e->>'reps','–','-'),'—','-'),' ','') as reps,
    e->'trainToFailure' as failure, e->>'progressionPhase' as phase
  from jsonb_array_elements(case when jsonb_typeof(p_exercises)='array' then p_exercises else '[]'::jsonb end) e
), stats as (
  select count(*)>=3 as enough,
    case when count(*)>0 and count(phase)=count(*) and min(phase)=max(phase)
      and min(phase) in ('light','medium','heavy') then min(phase) end as explicit_phase, array_agg(distinct reps) as ranges,
    bool_and(failure is not distinct from 'false'::jsonb) as no_failure,
    bool_or(failure='true'::jsonb) as some_failure,
    bool_and(coalesce(jsonb_typeof(failure)='boolean',false)) as flags_known
  from rows
)
select case
  when explicit_phase is not null then explicit_phase
  when enough and flags_known and no_failure and ranges @> array['10-12','12-15']
    and ranges <@ array['10-12','12-15'] then 'light'
  when enough and flags_known and some_failure and ranges @> array['8-10','10-12']
    and ranges <@ array['8-10','10-12','12-15'] then 'medium'
  when enough and flags_known and some_failure and ranges @> array['6-8','8-10']
    and ranges <@ array['6-8','8-10','12-15'] then 'heavy'
end from stats
$function$;

-- Keep the active individualized configuration and its fingerprint in sync.
-- Only change docs text for an already-approved, fingerprint-matched cycle.
WITH approved AS (
  SELECT r.user_id,r.rules AS previous_rules,
     r.rules||E'\n\n[Общее правило FORMA, 14.12.2026]\n'
      ||'На одинаковом упражнении и снаряде прогрессия идёт по подтверждённому факту того же блока. '
      ||'База: тяжёлый 5–7, средний 8–10, лёгкий 10–12; небазовые +2 к обеим границам. '
      ||'Без периодизации всегда средний диапазон. До верхней границы +1 повтор без прибавки веса. '
      ||'При чистом достижении верхней границы во всех назначенных подходах прибавь ступень и вернись к нижней границе. '
      ||'Ступени: штанга 5 кг, гантель 2 кг, блок 4 кг, жим платформы 20 кг при текущем весе ниже 300 кг, с 300 кг 10 кг. '
      ||'Не повышай вес при неподтверждённом, несопоставимом или неполном результате и при ограничениях. '
      ||'Эти диапазоны и ступени замещают прежние цифры прогрессии; индивидуальный объём, состав, порядок, восстановление и ограничения сохраняются.'
       AS updated_rules
  FROM private.coach_program_rules r
  JOIN private.coach_instant_cycles c ON c.user_id=r.user_id AND c.rules_hash=md5(r.rules)
  WHERE strpos(r.rules,'[Общее правило FORMA, 14.12.2026]')=0
), written AS (
  UPDATE private.coach_program_rules r
  SET rules=a.updated_rules,updated_at=clock_timestamp()
  FROM approved a WHERE r.user_id=a.user_id AND r.rules=a.previous_rules
  RETURNING r.user_id,md5(a.previous_rules) AS previous_hash,md5(r.rules) AS updated_hash
)
UPDATE private.coach_instant_cycles c SET rules_hash=w.updated_hash
FROM written w WHERE c.user_id=w.user_id AND c.rules_hash=w.previous_hash;
DO $check$
DECLARE
 e jsonb:='{"exercise":"Жим штанги лёжа","sets":3,"weight":89}'::jsonb;
 r jsonb:='{"exercise":"Жим штанги лёжа","sets":3,"reps":8,"weight":89}'::jsonb;
 n jsonb;
BEGIN
 n:=private.forma_progression_next(e,r,'medium',3,true);
 IF n->>'weight' IS DISTINCT FROM '89' OR n->>'startReps' IS DISTINCT FROM '9'
    OR n->>'reps' IS DISTINCT FROM '8–10' THEN
   RAISE EXCEPTION 'FORMA medium repeat test failed';
 END IF;
 n:=private.forma_progression_next(e,r||'{"reps":10}'::jsonb,'medium',3,true);
 IF n->>'weight' IS DISTINCT FROM '94' OR n->>'startReps' IS DISTINCT FROM '8' THEN
   RAISE EXCEPTION 'FORMA medium load step test failed';
 END IF;
 e:='{"exercise":"Жим ногами","sets":3,"weight":300}'::jsonb;
 r:=e||'{"reps":7}'::jsonb;
 n:=private.forma_progression_next(e,r,'heavy',3,true);
 IF n->>'weight' IS DISTINCT FROM '310' OR n->>'startReps' IS DISTINCT FROM '5'
    OR n->>'reps' IS DISTINCT FROM '5–7' THEN
   RAISE EXCEPTION 'FORMA knee-press threshold test failed';
 END IF;
 IF has_function_privilege('authenticated','private.forma_progression_next(jsonb,jsonb,text,integer,boolean)','EXECUTE') THEN
   RAISE EXCEPTION 'FORMA helper grant changed';
 END IF;
END
$check$;
