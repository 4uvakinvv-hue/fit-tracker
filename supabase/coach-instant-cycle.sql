-- Install through a migration. Approved member slots and rule fingerprints are provisioned privately.

create table private.coach_instant_cycles (
 user_id uuid primary key references auth.users(id) on delete cascade,
 rules_hash text not null,
 marker text not null,
 slots jsonb not null check (jsonb_typeof(slots)='array' and jsonb_array_length(slots)>1)
);
revoke all on private.coach_instant_cycles from public, anon, authenticated;

create function private.forma_publish_cycle_successor(session_row public.sessions)
returns void language plpgsql security definer set search_path='' as $cycle$
declare
 cfg private.coach_instant_cycles%rowtype;
 parent public.coach_workout_plans%rowtype;
 next_slot jsonb;
 exercises jsonb;
 source_pos integer;
 flags text;
begin
 select * into cfg from private.coach_instant_cycles where user_id=session_row.user_id;
 if not found or not exists (
   select 1 from private.coach_program_rules r
   where r.user_id=cfg.user_id and md5(r.rules)=cfg.rules_hash
 ) then return; end if;
 if not exists (
   select 1 from public.coach_memberships m where m.user_id=cfg.user_id
   and m.status='active' and (m.access_until is null or m.access_until>now())
 ) then return; end if;
 perform pg_advisory_xact_lock(hashtextextended(cfg.user_id::text,0));
 select * into parent from public.coach_workout_plans
 where user_id=cfg.user_id and status='published' order by created_at desc,id desc limit 1;
 if parent.id is distinct from session_row.coach_plan_id then return; end if;
 if exists (select 1 from public.coach_workout_plans where source_session_id=session_row.id) then return; end if;

 select concat_ws(' ',session_row.coach_feedback,string_agg(concat_ws(' ',r->>'comment',r->>'userWishes'),' '))
 into flags from jsonb_array_elements(coalesce(session_row.base_rows,'[]')||coalesce(session_row.extra_rows,'[]')) r;
 if flags ~* '\m(бол[ьи]|болит|болело|травм[ауы]|прострел|онемение|головокружение|убрать|заменить|переставить|добавить|отменить)\M' then return; end if;

 select ord::int into source_pos from jsonb_array_elements(cfg.slots) with ordinality s(slot,ord)
 where slot->>'title'=parent.title;
 if source_pos is null then return; end if;
 next_slot:=cfg.slots->(source_pos % jsonb_array_length(cfg.slots));

 select jsonb_agg(
   case when fact.weight is null then exercise
   else exercise || jsonb_build_object('weight',
     case when fact.clean and fact.weight>0 and fact.min_reps>=bounds.upper_reps
       then round(fact.weight*1.025,1) else fact.weight end,
     'startReps',case when fact.clean and fact.min_reps>=bounds.lower_reps
                 and fact.min_reps<bounds.upper_reps then fact.min_reps+1 else bounds.lower_reps end)
   end order by ord)
 into exercises
 from jsonb_array_elements(next_slot->'exercises') with ordinality items(exercise,ord)
 cross join lateral (
   select substring(exercise->>'reps' from '^[0-9]+')::int as lower_reps,
          substring(exercise->>'reps' from '[0-9]+$')::int as upper_reps
 ) bounds
 left join lateral (
   select replace(r->>'weight',',','.')::numeric as weight,
          coalesce(r->>'comment','')='' and coalesce(s.coach_feedback,'')=''
            and approaches.count=(exercise->>'sets')::int
            and approaches.same_weight and approaches.clean as clean,
          approaches.min_reps
   from public.sessions s
   join public.coach_workout_plans p on p.id=s.coach_plan_id and p.user_id=s.user_id
   cross join lateral jsonb_array_elements(coalesce(s.base_rows,'[]')||coalesce(s.extra_rows,'[]')) r
   cross join lateral (
     select count(*) as count,
            min(case when a->>'reps' ~ '^[0-9]{1,3}$' then (a->>'reps')::int end) as min_reps,
            bool_and(coalesce(replace(a->>'weight',',','.')=replace(r->>'weight',',','.'),false)) as same_weight,
            bool_and(coalesce(a->>'reps' ~ '^[0-9]{1,3}$',false) and coalesce(a->>'comment','')='') as clean
     from jsonb_array_elements(case when jsonb_typeof(r->'approaches')='array' then r->'approaches' else '[]' end) a
   ) approaches
   where s.user_id=cfg.user_id and s.type='gym' and s.confirmed and s.id<>session_row.id
     and p.title=next_slot->>'title' and r->>'exercise'=exercise->>'exercise'
     and replace(r->>'weight',',','.') ~ '^[0-9]{1,4}(\.[0-9]{1,3})?$'
     and coalesce(concat_ws(' ',r->>'comment',s.coach_feedback),'') !~* '\m(бол[ьи]|болит|травм[ауы]|прострел|онемение)\M'
   order by s.date desc,s.created_at desc,s.id desc limit 1
 ) fact on true;
 if exercises is null then return; end if;

 insert into public.coach_workout_plans(user_id,title,scheduled_date,notes,status,exercises,source_session_id,created_at)
 values(cfg.user_id,next_slot->>'title',session_row.date+2,
   concat('[',cfg.marker,' day=',source_pos % jsonb_array_length(cfg.slots)+1,'] ',
     next_slot->>'notes',
     case when nullif(session_row.coach_feedback,'') is not null then
       E'\nПожелания из сохранённой тренировки: '||left(session_row.coach_feedback,1000) end),
   'published',exercises,session_row.id,clock_timestamp())
 on conflict do nothing;
end;
$cycle$;
revoke all on function private.forma_publish_cycle_successor(public.sessions) from public, anon, authenticated;
CREATE OR REPLACE FUNCTION private.forma_autopublish_next_coach_plan()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 parent public.coach_workout_plans%rowtype;
 user_pref private.coach_load_preferences%rowtype;
 wanted text:=left(btrim(coalesce(NEW.coach_feedback,NEW.base_rows->0->>'userWishes','')),1500);
 next_exercises jsonb:='[]'::jsonb;
 item jsonb; fact jsonb; updated jsonb;
 old_note text; comment_text text;
 actual_weight numeric; actual_reps numeric; actual_sets int;
 low_reps int; high_reps int; next_reps int; suggested_weight numeric;
 issue boolean; safety_flags boolean;
 tip text; summary text; i int;
begin
 if NEW.type<>'gym' or NEW.coach_plan_id is null or NEW.confirmed is distinct from true then return NEW; end if;
 if exists (select 1 from private.coach_instant_cycles where user_id=NEW.user_id) then return NEW; end if;
 select * into parent from public.coach_workout_plans
 where id=NEW.coach_plan_id and user_id=NEW.user_id;
 if not found then return NEW; end if;
 if not exists(select 1 from public.coach_memberships m
 where m.user_id=NEW.user_id and m.status='active' and (m.access_until is null or m.access_until>now())) then return NEW; end if;
 if exists(select 1 from public.coach_workout_plans p where p.source_session_id=NEW.id) then return NEW; end if;
 select * into user_pref from private.coach_load_preferences where user_id=NEW.user_id;
 if not found then
   user_pref.target_sets:=2; user_pref.auto_progress:=false; user_pref.use_rir:=true;
 end if;

 -- Conservative red-flag check; not a medical diagnosis.
 safety_flags:= wanted ~* '\m(боль|боли|болит|болело|травма|травмы|прострел|онемение|головокружение|беременность)\M';
 if safety_flags or exists(select 1 from jsonb_array_elements(coalesce(NEW.base_rows,'[]'::jsonb)) x
  where coalesce(x->>'comment','') ~* '\m(боль|боли|болит|болело|травма|травмы|прострел|онемение|головокружение)\M')
 then return NEW; end if;

 for i in 0..jsonb_array_length(parent.exercises)-1 loop
   item:=parent.exercises->i;
   fact:=coalesce(NEW.base_rows->i,'{}'::jsonb);
   actual_weight:=case when replace(coalesce(fact->>'weight',''),',','.') ~ '^[0-9]{1,4}(\.[0-9]+)?$' then replace(fact->>'weight',',','.')::numeric else null end;
   actual_reps:=case when replace(coalesce(fact->>'reps',''),',','.') ~ '^[0-9]{1,3}(\.[0-9]+)?$' then replace(fact->>'reps',',','.')::numeric else null end;
   actual_sets:=case when coalesce(fact->>'sets','') ~ '^[0-9]{1,2}$' then (fact->>'sets')::int else null end;
   suggested_weight:=case when replace(coalesce(item->>'weight',''),',','.') ~ '^[0-9]{1,4}(\.[0-9]+)?$' then replace(item->>'weight',',','.')::numeric else null end;
   low_reps:=coalesce(((regexp_match(coalesce(item->>'reps',''),'[0-9]+'))[1])::int,10);
   high_reps:=coalesce(((regexp_match(coalesce(item->>'reps',''),'[0-9]+[^0-9]+([0-9]+)'))[1])::int,low_reps+2);
   if high_reps<low_reps then high_reps:=low_reps; end if;
   next_reps:=low_reps;
   comment_text:=left(coalesce(fact->>'comment',''),400);
   old_note:=left(coalesce(item->>'comment',''),900);
   issue:=comment_text ~* '(очень[[:space:]]+тяжел|тяжело|сложно|не[[:space:]]+получилось|рывк|нарушен|нарушилась|нарушение[[:space:]]+техник|не[[:space:]]+могу)';
   if comment_text ~* 'не[[:space:]]+тяжело' then issue:=false; end if;
   tip:='Вес на том же снаряде, перед подходами лёгкая разминка; контроль техники. ';

   -- No equivalent exercise / missing results = no invented growth.
   if nullif(fact->>'exercise','') is distinct from nullif(item->>'exercise','')
        or actual_weight is null or actual_reps is null or actual_sets is null then
      suggested_weight:=coalesce(actual_weight,suggested_weight);
      next_reps:=low_reps;
      tip:=tip||'Не все данные подтверждены или вариант упражнения изменён: сначала проверь индивидуальную нагрузку, не считай назначение фактическим результатом. ';
   elsif issue or actual_reps < low_reps then
      suggested_weight:=actual_weight;
      next_reps:=low_reps;
      tip:=tip||'Отмечена чрезмерная тяжесть/техника либо результат ниже диапазона: НЕ повышай вес; при необходимости уменьши ближайшей ступенью. ';
   elsif user_pref.auto_progress then
      if actual_reps >= high_reps and actual_weight>0 then
        suggested_weight:=round((actual_weight*1.025)*2)/2;
        next_reps:=low_reps;
        tip:=tip||'Прогрессия по весу: ориентир +2,5% (округление до 0,5 кг), выбери ближайшую доступную небольшую ступень и проверь разминкой. Если 3 чистых подхода не получаются, верни прежний вес. ';
      elsif actual_reps>=high_reps then
        suggested_weight:=actual_weight;next_reps:=low_reps;
        tip:=tip||'Упражнение с собственным весом: для повышения сложности используй больше контролируемых повторений или сложность варианта по факту. ';
      else
        suggested_weight:=actual_weight;
        next_reps:=least(high_reps,greatest(low_reps,floor(actual_reps)::int+1));
        tip:=tip||format('Прогрессия повторений: тот же вес, целевой средний результат %s повторений с чистой техникой. ',next_reps);
      end if;
   else
     suggested_weight:=actual_weight;
     tip:=tip||'Нагрузка удержана до экспертного пересмотра. ';
   end if;

   summary:=format('Прошлый факт: %s подходов × %s повторений (среднее) × %s кг. %s',
      coalesce(actual_sets::text,'неизвестно'),coalesce(actual_reps::text,'неизвестно'),
      coalesce(actual_weight::text,'неизвестно'),
      case when comment_text<>'' then 'Комментарий: '||comment_text else '' end);
   updated:=item || jsonb_build_object(
     'sets',user_pref.target_sets,
     'weight',suggested_weight,
     'startReps',next_reps,
     'trainToFailure',false,
     'comment',left(old_note||E'\n'||tip||E'\n'||summary,2200));
   if user_pref.use_rir is false then
     updated:=updated-'targetRir'-'rir'-'setRir';
   end if;
   next_exercises:=next_exercises||jsonb_build_array(updated);
 end loop;

 insert into public.coach_workout_plans(user_id,title,scheduled_date,notes,status,exercises,source_session_id)
 values (NEW.user_id,'Следующая тренировка · прогрессия',null,
    'План сформирован после сохранения подтверждённой тренировки. Каждый полноценный результат без боли, чрезмерной тяжести и нарушений техники ведёт к прогрессии — через увеличение веса либо повторений. '
    ||'Для этих профилей RIR не требуется. В обычных тренировках НЕ ДО ОТКАЗА, отказ только по отдельному явно отмеченному назначению. '
    ||'Прогрессия по весу +2,5% — осторожный рабочий алгоритм, а не универсальный научный закон; техника и комфорт важнее точной цифры. '
    ||'Если недостаточно восстановления или заметное ухудшение самочувствия, перенеси тренировку. Пожелания сохранены для проверки тренером: '
    ||coalesce(nullif(wanted,''),'не указаны')
    ||'. Исходная дата '||NEW.date::text
 , 'published',next_exercises,NEW.id)
 on conflict do nothing;
 return NEW;
end;
$function$;

create function private.forma_after_cycle_workout()
returns trigger language plpgsql security definer set search_path='' as $hook$
begin
 if exists (select 1 from private.coach_instant_cycles where user_id=NEW.user_id) then
   perform private.forma_publish_cycle_successor(NEW);
 end if;
 return NEW;
exception when others then
 raise warning 'FORMA cycle successor failed for session %, SQLSTATE %', NEW.id, SQLSTATE;
 return NEW;
end;
$hook$;
revoke all on function private.forma_after_cycle_workout() from public, anon, authenticated;

create trigger trg_forma_cycle_successor
after insert on public.sessions for each row
when (new.type='gym' and new.confirmed and new.coach_plan_id is not null)
execute function private.forma_after_cycle_workout();

