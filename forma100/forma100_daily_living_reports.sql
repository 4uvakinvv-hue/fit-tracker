-- Applied in FORMA Supabase on 2026-11-30; requires forma100_baselines and pg_cron. No personal data.
create table public.forma100_daily_reports (
 user_id uuid not null references public.forma100_baselines(user_id) on delete cascade,
 report_day date not null,
 program_day integer not null check (program_day between 1 and 100),
 participants jsonb not null check (jsonb_typeof(participants)='array' and jsonb_array_length(participants)=9),
 curator_text text not null check (length(curator_text) between 1 and 1800),
 curator_source text not null default 'rules' check (curator_source in ('rules','chatgpt')),
 input_status text not null check (input_status in ('available','missing','stale')),
 generated_at timestamptz not null default now(), ai_at timestamptz,
 primary key(user_id,report_day)
);
alter table public.forma100_daily_reports enable row level security;
revoke all on table public.forma100_daily_reports from public,anon,authenticated;
grant select on table public.forma100_daily_reports to authenticated;
grant select,insert,update,delete on table public.forma100_daily_reports to service_role;
create policy forma100_reports_read_own on public.forma100_daily_reports for select to authenticated using ((select auth.uid())=user_id);
CREATE OR REPLACE FUNCTION private.forma100_virtual_day(p_day integer, p_previous jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
with people(id,name,habit,rate,initial,goal,gender) as (values
 (0,'Алексей','Заранее собирает обед',0.88,93.0,86.0,'male'),
 (1,'Игорь','Работает по сменам',0.49,98.0,91.0,'male'),
 (2,'Максим','Часто обедает вне дома',0.68,95.0,87.0,'male'),
 (3,'Лена','Планирует покупки на неделю',0.83,76.0,71.0,'female'),
 (4,'Илья','Обедает по расписанию',0.79,96.0,90.0,'male'),
 (5,'Марина','В будни ест между встречами',0.65,83.0,78.0,'female'),
 (6,'Роман','Часто ездит в командировки',0.60,101.0,95.0,'male'),
 (7,'Ника','Устаёт готовить после работы',0.51,82.0,76.0,'female'),
 (8,'Денис','Пишет список покупок уже в магазине',0.37,94.0,89.0,'male')
), rnd as (
 select *, ((('x'||substr(md5(id::text||'/follow/'||p_day),1,7))::bit(28)::int)::numeric/268435456)<rate as kept,
 (('x'||substr(md5(id::text||'/event/'||p_day),1,7))::bit(28)::int)%4 as e,
 (('x'||substr(md5(id::text||'/variation/'||p_day),1,7))::bit(28)::int)::numeric/268435456 as v,
 coalesce((p_previous->id->>'trend')::numeric,initial) as prev_trend,
 coalesce((p_previous->id->>'kept')::boolean,true) as prev_kept
 from people
), stories as (
 select *,case when kept and not prev_kept then 'recovery' when kept then 'steady' else 'missed' end as kind,
 prev_trend + case when kept then -0.035-0.045*v else 0.015+0.025*v end as trend
 from rnd
), details as (
 select *,round(trend+(v-0.5)*0.5,1) as weight,
 case kind when 'recovery' then (array['После трудного дня вернулся обычный завтрак.','Снова получилось собрать обед заранее.','После поездки восстановлен привычный ритм питания.','На завтра запланированы продукты.'])[e+1]
 when 'steady' then (array['Обед подготовлен заранее, к ужину добавлены овощи.','Порции разложены до начала ужина.','Телефон остался в стороне во время еды.','Дневник заполнен сразу после ужина.'])[e+1]
 else (array['После смены пропущена запись в дневнике.','Из-за поездки привычный режим сбился.','На встрече появился незапланированный перекус.','Ужин получился поздним после рабочего дня.'])[e+1] end as event,
 case kind when 'recovery' then (array['Возвращение к привычному завтраку — хороший ход.','Обычный обед снова на месте.','Важен следующий нормальный приём пищи.','Хороший небольшой шаг.'])[e+1]
 when 'steady' then (array['В холодильнике уже лежало решение.','Порция выбрана заранее — меньше суеты.','Телефон пережил разлуку. Ужин тоже.','Вечером не пришлось играть в детектива.'])[e+1]
 else (array['После смены можно восстановить записи без давления.','Следующий обычный приём пищи важнее вчерашнего сбоя.','Проверь, был ли это голод или привычка.','Заранее подготовленный ужин может помочь.'])[e+1] end as coach
 from stories
)
select jsonb_agg(jsonb_build_object('id',id,'name',name,'habit',habit,'gender',gender,'initial',initial,'goal',goal,'weight',weight,'trend',trend,'loss',round(initial-weight,1),'progress',greatest(0,least(100,round((initial-weight)/(initial-goal)*100))),'event',event,'coach',coach,'kept',kept,'virtual',true) order by id) from details
$function$;
revoke all on function private.forma100_virtual_day(integer,jsonb) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION private.forma100_close_days(p_now timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare b record; d date; n integer; previous jsonb; diary jsonb; report_text text; status text; added integer:=0; row_count integer;
begin
 for b in select user_id,measured_on from public.forma100_baselines loop
   perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('forma100:'||b.user_id::text,0));
   for d in select g::date from pg_catalog.generate_series(b.measured_on::timestamp,least(b.measured_on+99,(p_now at time zone 'Europe/Moscow')::date-1)::timestamp,interval '1 day') g loop
     if exists(select 1 from public.forma100_daily_reports r where r.user_id=b.user_id and r.report_day=d) then continue; end if;
     n:=d-b.measured_on+1;
     select r.participants into previous from public.forma100_daily_reports r where r.user_id=b.user_id and r.report_day=d-1;
     select x into diary from public.fatsecret_diary_cache c cross join lateral jsonb_array_elements(c.payload->'days') x where c.user_id=b.user_id and c.expires_at>now() and x->>'date'=d::text limit 1;
     if diary is null then status:='stale'; report_text:='Свежих записей за завершённый день нет. Уточним питание и самочувствие, а не будем делать выводы на пустом месте.';
     elsif coalesce((diary->>'entryCount')::int,0)=0 then status:='missing'; report_text:='Дневник за вчера пуст. Это не означает, что еды не было. Расскажи, как прошёл день и как себя чувствуешь.';
     else status:='available'; report_text:='Записи питания получены. Полноту дневника и пищевые привычки нужно уточнить. Сохраняем согласованный план без компенсаций.'; end if;
     if n=14 then report_text:=report_text||' Калибровка завершилась: согласуем следующий калораж после анализа динамики.'; end if;
     insert into public.forma100_daily_reports(user_id,report_day,program_day,participants,curator_text,input_status)
     values(b.user_id,d,n,private.forma100_virtual_day(n,coalesce(previous,'[]'::jsonb)),report_text,status) on conflict do nothing;
     get diagnostics row_count=ROW_COUNT; added:=added+row_count;
   end loop;
 end loop;
 return added;
end $function$;
revoke all on function private.forma100_close_days(timestamptz) from public,anon,authenticated;
select cron.schedule('forma100-close-days','*/15 * * * *',$job$select private.forma100_close_days();$job$);
