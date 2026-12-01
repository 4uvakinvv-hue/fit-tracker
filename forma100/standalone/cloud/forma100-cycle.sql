-- Program facts are generated in PostgreSQL and persisted once per day.
-- Narrative text is optional and can only decorate those facts.
create or replace function private.forma100_virtual_day(p_day integer, p_previous jsonb)
returns jsonb language sql immutable set search_path to '' as $$
with roster(id,name,habit,discipline,initial,goal,gender,age,profession,family,reason,trigger,voice,first_arc,mid_arc,last_arc,first_action,mid_action,last_action) as (values
 (0,'Алексей','Собирает обед заранее',88,93.0,86.0,'male',39,'Логист','Жена и сын','Хочет перестать есть на бегу','Сбой планов','Коротко, как в маршрутном листе','Запуск склада','Поздние инвентаризации','Отпуск без расписания','выделить обед до первой планёрки','держать запасной обед на работе','выбрать обычный завтрак даже в отпуске'),
 (1,'Игорь','Работает по сменам',50,98.0,91.0,'male',45,'Диспетчер','Воспитывает дочь','Хочет регулярного питания между сменами','Усталость после ночи','Сухой юмор, считает время сменами','Серия ночных смен','Дежурство за коллегу','Ранние выезды с дочерью','собрать еду перед ночной сменой','выделить перерыв вместе со сменщиком','завтракать до выезда'),
 (2,'Максим','Часто обедает вне дома',68,95.0,87.0,'male',32,'Менеджер по продажам','Живёт с партнёршей','Устал заканчивать встречи без обеда','Обеды с клиентами','Открыто признаёт свои отговорки','Выставка','Неделя клиентских встреч','Первый выходной без созвонов','уходить на обед между демо','смотреть меню до встречи','оставить телефон в другой комнате'),
 (3,'Лена','Планирует покупки на неделю',83,76.0,71.0,'female',37,'Архитектор','Двое детей','Хочет спокойнее есть вместе с семьёй','Ужины под дедлайн','Объясняет через примеры, без приказов','Сдача проекта','Семейное торжество','Каникулы у детей','собирать быстрый ужин из заготовок','поесть до приезда гостей по обычному графику','планировать покупки вместе с детьми'),
 (4,'Илья','Обедает по расписанию',79,96.0,90.0,'male',41,'Наладчик оборудования','Живёт с женой, помогает отцу','Хочет меньше решать на пустой желудок','Сверхурочные','Говорит о еде как о практической задаче','Пуск новой линии','Ремонт у отца','Подмены на заводе','согласовать нормальный перерыв с бригадой','взять готовый обед с собой','проверять, голод ли это после смены'),
 (5,'Марина','В будни ест между встречами',65,83.0,78.0,'female',34,'Руководитель команды','Живёт одна, помогает сестре','Хочет вернуть обед в рабочий день','Уведомления и конфликты','Быстрая речь, сравнивает ситуации с работой','Три дня собеседований','Дедлайн команды','Переезд сестры','заблокировать полчаса в календаре','выключить уведомления за обедом','договориться об обеде до начала переезда'),
 (6,'Роман','Часто ездит в командировки',60,101.0,95.0,'male',44,'Сервисный инженер','Семья в другом городе','Хочет вернуть предсказуемое питание в дороге','Переносы рейсов','Рассказывает байки из поездок','Командировка','Разъезды по объектам','Отпуск с семьёй','проверить, где нормально поесть рядом с гостиницей','взять с собой еду на длинный переезд','отвести время на семейный завтрак'),
 (7,'Ника','Устаёт готовить после работы',51,82.0,76.0,'female',29,'Мастер по свету','Живёт с подругой','Хочет ужинать до того, как свалится от усталости','Очень позднее возвращение','Самоирония и короткие реплики','Монтаж спектакля','Серия поздних репетиций','Фестиваль','держать дома продукты для быстрого ужина','делать паузу на нормальную еду до прогона','обсудить с коллегами обед до выезда'),
 (8,'Денис','Составляет список уже в магазине',37,94.0,89.0,'male',36,'Монтажёр','Сын проводит у него выходные','Хочет реже жить на доставке','Затянувшийся монтаж и скука','Много оправданий, иногда ловит себя на них','Срочный монтаж','Три свободных вечера','Гости на выходных','записать список до выхода из дома','поесть за столом с выключенным экраном','обсудить с гостями время ужина заранее')
), acts as (
  select *,
    case when p_day>=1 and p_day<100 and p_day between 3+id*2 and 5+id*2 then 1
         when p_day between 34+id*2 and 39+id*2 then 2
         when p_day between 72+id*2 and 77+id*2 then 3 else 0 end as act,
    coalesce(p_previous->id->>'arc_id','0')::int as previous_arc,
    coalesce((p_previous->id->>'habit_strength')::int,30+discipline/3) as previous_strength
  from roster
), active as (
  select *,
    (array[first_arc,mid_arc,last_arc])[act] as arc,
    (array[first_action,mid_action,last_action])[act] as action,
    case act when 1 then 3+id*2 when 2 then 34+id*2 when 3 then 72+id*2 end as starts,
    case act when 1 then 5+id*2 when 2 then 39+id*2 when 3 then 77+id*2 end as ends,
    (('x'||substr(md5(id||'/'||p_day||'/follow'),1,7))::bit(28)::int)%100 as draw,
    (('x'||substr(md5(id||'/'||p_day||'/drift'),1,7))::bit(28)::int)%13 as drift
  from acts
), day_result as (
  select *,
    draw<greatest(12,least(94,discipline+(previous_strength-55)/3-case when act>0 then 18 else 0 end)) as kept,
    coalesce((p_previous->id->>'trend')::numeric,initial) as previous_trend
  from active
), next_state as (
  select *,
    greatest(15,least(95,previous_strength+case when kept then 1 when act>0 then -2 else -1 end)) as strength,
    greatest(goal-1,previous_trend+(drift-6)*0.01-case when kept then 0.035 else 0 end) as trend,
    case when kept and draw<discipline-20 then 'on_plan'
         when kept then 'within_tolerance'
         when draw<least(99,discipline+case when discipline>=75 then 19 else 12 end) then 'off_plan'
         else 'mostly_skipped' end as adherence_status,
    case when act>0 and p_day=starts then 'start'
         when act>0 and p_day=ends then 'end'
         when act>0 then 'continue'
         when previous_arc>0 then 'recover'
         when p_day=100 then 'reflection'
         when p_day%7=(id+2)%7 then 'exchange'
         when p_day%5=(id+1)%5 then 'practice'
         else 'routine' end as phase
  from day_result
), narrative as (
 select *,
   case adherence_status
     when 'on_plan' then 0
     when 'within_tolerance' then (1+drift%10)*case when draw%2=0 then 1 else -1 end
     when 'off_plan' then (11+drift)*case when draw%2=0 then 1 else -1 end
   end as kcal_deviation_percent,
   case when adherence_status='mostly_skipped' then array['diary','meals','mindful']
        else array[]::text[] end as missed_agreements,
   case phase
     when 'start' then arc||': первый день. Задача — '||action||'.'
     when 'continue' then arc||': день '||(p_day-starts+1)||' из '||(ends-starts+1)||'. '||
       case when kept then 'Удалось '||action||'.' else 'Задача пока не получилась. Завтра проверит, что можно поменять.' end
     when 'end' then arc||': последний день. '||
       case when kept then 'Получилось '||action||'.' else 'Стабильного ритма пока нет. Следующий шаг — обычный приём пищи.' end
     when 'recover' then 'После события «'||(p_previous->id->>'arc_title')||'» возвращается к привычному плану.'
     when 'reflection' then 'Последний день программы. '||
       case when strength>=previous_strength and strength>=55 then 'Выбирает привычку, которую получилось закрепить.' else 'Выбирает один небольшой шаг, который можно продолжить.' end
     when 'exchange' then 'Обмен опытом в группе. Тема — «'||habit||'».'
     when 'practice' then case when kept then 'Сегодня получилось: ' else 'Сегодня трудно: ' end||
       (array[first_action,mid_action,last_action])[least(3,1+(p_day-1)/34)]||'.'
     else case when kept then 'В обычном ритме: '||habit||'.' else 'Привычный план сегодня дал сбой. Проведёт следующий приём пищи в обычном режиме.' end
   end as event
 from next_state
), links as (
 select a.*, b.name as partner
 from narrative a left join narrative b on a.phase='exchange' and b.id=(a.id+1+p_day%8)%9
)
select jsonb_agg(jsonb_build_object(
 'id',id,'name',name,'habit',habit,'gender',gender,'age',age,'profession',profession,'family',family,'reason',reason,
 'trigger',trigger,'voice',voice,'virtual',true,'initial',initial,'goal',goal,'weight',round(trend+(drift-6)*0.035,1),
 'trend',trend,'loss',round(initial-trend,1),'progress',greatest(0,least(100,round((initial-trend)/(initial-goal)*100))),
 'kept',kept,'adherence_status',adherence_status,'kcal_deviation_percent',kcal_deviation_percent,
 'missed_agreements',missed_agreements,
 'habit_strength',strength,'arc_id',act,'arc_title',arc,'arc_start',starts,'arc_end',ends,'phase',phase,
 'event',event || coalesce(' Собеседник — '||partner||'.','') ||
   case adherence_status
     when 'on_plan' then ' План на день выполнен.'
     when 'within_tolerance' then ' Калории в пределах 10% от плана.'
     when 'off_plan' then ' Отклонение по калориям больше 10%.'
     when 'mostly_skipped' then ' Дневник пуст, режим питания сбился, договорённость есть без отвлечений пропущена.'
   end,
 'interaction',case when partner is not null then (id+1+p_day%8)%9 end,'coach',''
) order by id) from links
$$;

create function private.forma100_review(p_user uuid,p_day date,p_start date)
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
    select b.block as cycle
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

create or replace function private.forma100_close_days(p_now timestamptz default now())
returns integer language plpgsql set search_path to '' as $$
declare
  b record; d date; n integer; previous jsonb; diary jsonb; report_text text; status text;
  added integer:=0; inserted integer; review jsonb; current_kcal integer; percent numeric;
  today date := (p_now at time zone 'Europe/Moscow')::date;
begin
  for b in select user_id,measured_on from public.forma100_baselines loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('forma100:'||b.user_id::text,0));
    for d in
      select g::date from pg_catalog.generate_series(b.measured_on::timestamp,least(b.measured_on+99,today-1)::timestamp,interval '1 day') g
      where g::date>=today-15 or not exists(select 1 from public.forma100_daily_reports r where r.user_id=b.user_id and r.report_day=g::date)
    loop
      n:=d-b.measured_on+1;
      select x into diary from public.fatsecret_diary_cache c cross join lateral jsonb_array_elements(c.payload->'days') x
      where c.user_id=b.user_id and c.expires_at>now() and c.fetched_at>=(d+1)::timestamp at time zone 'Europe/Moscow'
        and x->>'date'=d::text limit 1;
      if diary is null then status:='stale'; report_text:='Жду свежую синхронизацию FatSecret за завершённый день.';
      elsif coalesce((diary->>'entryCount')::int,0)=0 then status:='missing'; report_text:='В свежей выгрузке дневник за день пуст. Нужно уточнить фактическое питание.';
      else status:='available'; report_text:='Записи питания получены. Полноту дневника можно подтвердить в разделе «Мой день».';
      end if;
      if exists(select 1 from public.forma100_daily_reports r where r.user_id=b.user_id and r.report_day=d) then
        if status<>'stale' then
          update public.forma100_daily_reports r set input_status=status,
            curator_text=case when curator_source='rules' then report_text else curator_text end
          where r.user_id=b.user_id and r.report_day=d and r.input_status='stale';
        end if;
        continue;
      end if;
      select r.participants into previous from public.forma100_daily_reports r where r.user_id=b.user_id and r.report_day=d-1;
      insert into public.forma100_daily_reports(user_id,report_day,program_day,participants,curator_text,input_status)
      values(b.user_id,d,n,private.forma100_virtual_day(n,coalesce(previous,'[]'::jsonb)),report_text,status) on conflict do nothing;
      get diagnostics inserted=ROW_COUNT;
      added:=added+inserted;
    end loop;
    -- Checkpoints are evaluated as of the start of the current Moscow day.
    review:=private.forma100_review(b.user_id,today,b.measured_on);
    if review is not null and (today=b.measured_on+14 or review->>'status'='candidate') then
      current_kcal:=private.forma100_goal(b.user_id,today);
      percent:=case when today=b.measured_on+14 then 0 else (review->>'percent')::numeric end;
      insert into public.forma100_targets(user_id,checkpoint,proposed,rationale)
      values(b.user_id,today,round(current_kcal*(1-percent/100)),
        case when today=b.measured_on+14 and review->>'status'='insufficient'
          then 'Калибровочные данные неполные. Пока сохраняем действующий план. Цель основного цикла можно согласовать вручную.'
          when today=b.measured_on+14 then 'Калибровка завершилась. Подтверди переход с текущим калоражем или предложи своё значение.'
          else 'Кандидат на снижение на '||percent||'%. Сравнены средние двух недель, проверено соблюдение КБЖУ. Решение за тобой.' end)
      on conflict(user_id,checkpoint) do nothing;
    end if;
  end loop;
  return added;
end $$;

revoke all on function private.forma100_virtual_day(integer,jsonb),private.forma100_close_days(timestamptz),
  private.forma100_review(uuid,date,date) from public,anon,authenticated;
