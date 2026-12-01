-- Run with owner SQL access. Every fixture is synthetic and rolled back.
begin;
insert into auth.users(id,raw_user_meta_data)
values ('40000000-0000-4000-8000-000000000001','{"name":"FORMA Integration Fixture"}'),
       ('40000000-0000-4000-8000-000000000002','{"name":"FORMA Access Fixture"}');
insert into public.forma100_baselines(user_id,measured_on,weight_kg,source)
values ('40000000-0000-4000-8000-000000000001',current_date-27,90,'manual'),
       ('40000000-0000-4000-8000-000000000002',current_date-27,90,'manual');

set local role authenticated;
select set_config('request.jwt.claim.sub','40000000-0000-4000-8000-000000000001',true);
select public.forma100_write('message','{"id":"10000000-0000-4000-8000-000000000001","message":"В пятницу поездка. Напомни про нормальный обед."}');
select public.forma100_write('message','{"id":"10000000-0000-4000-8000-000000000001","message":"В пятницу поездка. Напомни про нормальный обед."}');
select public.forma100_write('settings','{"agreements":{"mindful":true}}');
select public.forma100_write('habit',jsonb_build_object('day',current_date,'observation','{"complete":true,"context":"normal"}'::jsonb));

do $test$
begin
  if jsonb_array_length(public.forma100_state()->'turns')<>1 then raise exception 'message duplication'; end if;
  if public.forma100_state()->>'kcal'<>'2400' then raise exception 'missing default calories'; end if;
  if public.forma100_state()->'settings'->'agreements'->>'mindful'<>'true' then raise exception 'settings lost'; end if;
  if has_table_privilege(current_user,'public.forma100_turns','UPDATE') then raise exception 'client can edit coach reply'; end if;
end $test$;

select set_config('request.jwt.claim.sub','40000000-0000-4000-8000-000000000002',true);
do $test$
begin
  if jsonb_array_length(public.forma100_state()->'turns')<>0 or exists(select 1 from public.forma100_turns) then raise exception 'owner isolation failed'; end if;
end $test$;
reset role;

do $test$
declare
  owner_id constant uuid := '40000000-0000-4000-8000-000000000001';
  work jsonb;
begin
  work:=private.forma100_claim_turn(owner_id);
  if work is null or not (work ? 'prompt') then raise exception 'message not claimed'; end if;
  if private.forma100_claim_turn(owner_id) is not null then raise exception 'in-flight duplicate'; end if;
  if private.forma100_finish_turn(owner_id,(work->>'id')::uuid,gen_random_uuid(),'Неверная аренда','[]') then raise exception 'invalid lease accepted'; end if;
  if not private.forma100_finish_turn(owner_id,(work->>'id')::uuid,(work->>'lease')::uuid,
    'Синтетический ответ для проверки доставки',
    jsonb_build_array(jsonb_build_object('kind','event','note','Тестовая поездка','event_day',current_date+3))) then
    raise exception 'valid reply failed';
  end if;
  if private.forma100_finish_turn(owner_id,(work->>'id')::uuid,(work->>'lease')::uuid,'Дубль','[]') then raise exception 'duplicated reply'; end if;
  if (select count(*) from private.forma100_coach_memory where user_id=owner_id)<>1 then raise exception 'event memory lost'; end if;
  if private.forma100_review(owner_id,current_date,current_date-27)->>'status'<>'insufficient' then raise exception 'missing data generated adjustment'; end if;
end $test$;

insert into public.forma100_targets(user_id,id,checkpoint,proposed,rationale)
values ('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002',current_date,2280,'Синтетическое предложение');
insert into public.forma100_daily_reports(user_id,report_day,program_day,participants,curator_text,input_status)
values ('40000000-0000-4000-8000-000000000001',current_date-1,1,
  private.forma100_virtual_day(1,'[]'),'Ожидание данных','stale');

do $test$
declare
  owner_id constant uuid := '40000000-0000-4000-8000-000000000001';
  comments jsonb := (select jsonb_agg(jsonb_build_object('id',i,'coach','Проверка '||i) order by i) from generate_series(0,8) i);
begin
  if not private.forma100_publish_night(owner_id,current_date-1,'stale','Синтетический комментарий',comments) then raise exception 'night publish failed'; end if;
  if private.forma100_publish_night(owner_id,current_date-1,'stale','Дубль',comments) then raise exception 'duplicate night publish'; end if;
  if private.forma100_night_context(owner_id) is not null then raise exception 'unnecessary retry'; end if;
  update public.forma100_daily_reports set input_status='available' where user_id=owner_id and report_day=current_date-1;
  if private.forma100_night_context(owner_id) is null then raise exception 'late snapshot unavailable'; end if;
  if private.forma100_publish_night(owner_id,current_date-1,'stale','Устаревший разбор',comments) then raise exception 'stale snapshot accepted'; end if;
  if not private.forma100_publish_night(owner_id,current_date-1,'available','Синтетический комментарий после синхронизации',comments)
    then raise exception 'late snapshot not published'; end if;
  if private.forma100_publish_night(owner_id,current_date-1,'available','Дубль',comments) then raise exception 'duplicate late publish'; end if;
  if private.forma100_export_stories(owner_id)->0->'cast'->0->>'coach'<>'Проверка 0' then raise exception 'export lost fictional narration'; end if;
  if (private.forma100_export_stories(owner_id)->0)::text like '%Синтетический комментарий%' then raise exception 'export contains real-user commentary'; end if;
end $test$;

set local role authenticated;
select set_config('request.jwt.claim.sub','40000000-0000-4000-8000-000000000001',true);
do $test$
begin
  if public.forma100_state()->>'kcal'<>'2400' then raise exception 'proposal applied without consent'; end if;
  if public.forma100_state()->'turns'->0->>'status'<>'answered' then raise exception 'reply unavailable to owner'; end if;
end $test$;
select public.forma100_write('target','{"id":"10000000-0000-4000-8000-000000000002","decision":"edited","kcal":2350}');
select public.forma100_write('target','{"id":"10000000-0000-4000-8000-000000000002","decision":"edited","kcal":2350}');
do $test$
begin
  if public.forma100_state()->>'kcal'<>'2350' then raise exception 'approval failed'; end if;
end $test$;
reset role;
rollback;
select 'Owner isolation, turn leases, memory, immutable reports, export and calorie approval passed' result;
