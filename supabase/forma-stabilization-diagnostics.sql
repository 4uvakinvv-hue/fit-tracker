-- Additive, isolated diagnostics. Deploy only as part of the approved stabilization release.
-- No changes to existing profile, session, step, rating, auth, or RLS data.
begin;
create schema if not exists forma_diagnostics_private;
revoke all on schema forma_diagnostics_private from public, anon, authenticated;
grant usage on schema forma_diagnostics_private to authenticated;

create table if not exists forma_diagnostics_private.reports (
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('android','ios','web')),
  received_at timestamptz not null default now(),
  report jsonb not null check (jsonb_typeof(report)='object' and octet_length(report::text)<=4096),
  primary key(user_id,platform)
);
alter table forma_diagnostics_private.reports enable row level security;
revoke all on table forma_diagnostics_private.reports from public, anon, authenticated;

-- Called solely via the security-invoker public RPC below. User ID is derived from
-- auth.uid() and matched to the expected device account to prevent cross-account races.
create or replace function forma_diagnostics_private.report(p_user_id uuid,p_report jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  uid uuid := auth.uid();
  k text;
  v jsonb;
  max_allowed bigint;
  stamp timestamptz;
  received timestamptz:=now();
  accepted integer;
begin
  if uid is null or p_user_id is distinct from uid then
    raise exception 'Forbidden' using errcode='42501';
  end if;
  if p_report is null or jsonb_typeof(p_report)<>'object'
     or octet_length(p_report::text)>4096 then
    raise exception 'Invalid diagnostic report' using errcode='22023';
  end if;
  -- Require exactly the defined fields; never accept arbitrary logs or text.
  if not p_report ?& array['version','platform','os','span_seconds','last_ok_at','last_sync_at','queue_count','requests','failed','cancelled','auth_errors','save_errors','network_errors','retries','total_ms','max_ms','statuses']
     or exists(select 1 from jsonb_object_keys(p_report) as key(name) where not name=any(array['version','platform','os','span_seconds','last_ok_at','last_sync_at','queue_count','requests','failed','cancelled','auth_errors','save_errors','network_errors','retries','total_ms','max_ms','statuses'])) then
    raise exception 'Invalid diagnostic fields' using errcode='22023';
  end if;
  if jsonb_typeof(p_report->'platform')<>'string' or not (p_report->>'platform')=any(array['android','ios','web'])
     or jsonb_typeof(p_report->'os')<>'string' or not (p_report->>'os')=any(array['android','ios','windows','macos','linux','unknown'])
     or (p_report->'version'<>'null'::jsonb and (jsonb_typeof(p_report->'version')<>'string' or (p_report->>'version') !~ '^[0-9]{1,4}\.[0-9]{1,4}$')) then
    raise exception 'Invalid diagnostic device' using errcode='22023';
  end if;
  foreach k in array array['span_seconds','queue_count','requests','failed','cancelled','auth_errors','save_errors','network_errors','retries','total_ms','max_ms'] loop
    v:=p_report->k;
    if k='queue_count' and v='null'::jsonb then continue; end if;
    max_allowed:=case k when 'span_seconds' then 604800 when 'queue_count' then 10000 when 'total_ms' then 12000000000 when 'max_ms' then 120000 else 100000 end;
    if jsonb_typeof(v)<>'number' or v::text !~ '^[0-9]{1,11}$' or v::text::numeric>max_allowed then
      raise exception 'Invalid diagnostic counter' using errcode='22023';
    end if;
  end loop;
  if ((p_report->>'failed')::integer+(p_report->>'cancelled')::integer)>(p_report->>'requests')::integer
     or greatest((p_report->>'auth_errors')::integer,(p_report->>'save_errors')::integer,(p_report->>'network_errors')::integer)>(p_report->>'failed')::integer
     or (p_report->>'max_ms')::bigint>(p_report->>'total_ms')::bigint then
    raise exception 'Invalid diagnostic counters' using errcode='22023';
  end if;
  foreach k in array array['last_ok_at','last_sync_at'] loop
    v:=p_report->k;
    if v='null'::jsonb then continue;end if;
    if jsonb_typeof(v)<>'string' or p_report->>k !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$' then
      raise exception 'Invalid diagnostic timestamp' using errcode='22023';
    end if;
    stamp:=(p_report->>k)::timestamptz;
    if stamp>received+interval '10 minutes' or stamp<received-interval '60 days' then
      -- A client clock discrepancy isn't a reason to reject the whole report.
      p_report:=jsonb_set(p_report,array[k],'null'::jsonb);
    end if;
  end loop;
  if jsonb_typeof(p_report->'statuses')<>'object' then
    raise exception 'Invalid diagnostic statuses' using errcode='22023';
  end if;
  for k,v in select key,value from jsonb_each(p_report->'statuses') loop
    if k !~ '^[1-5][0-9][0-9]$' or jsonb_typeof(v)<>'number' or v::text !~ '^[0-9]{1,6}$' or v::text::numeric>100000 then
      raise exception 'Invalid diagnostic statuses' using errcode='22023';
    end if;
  end loop;
  -- One bounded summary per user and platform; concurrent duplicate reports are
  -- atomically throttled. Reports are advisory and cannot modify business data.
  insert into forma_diagnostics_private.reports as r(user_id,platform,received_at,report)
  values(uid,p_report->>'platform',received,p_report)
  on conflict(user_id,platform) do update set received_at=excluded.received_at,
    report=excluded.report||jsonb_build_object(
      'last_ok_at',greatest(excluded.report->>'last_ok_at',r.report->>'last_ok_at'),
      'last_sync_at',greatest(excluded.report->>'last_sync_at',r.report->>'last_sync_at')
    )
    where r.received_at<=excluded.received_at-interval '5 minutes';
  get diagnostics accepted=row_count;
  return accepted=1;
end;
$$;
revoke all on function forma_diagnostics_private.report(uuid,jsonb) from public,anon,authenticated;
grant execute on function forma_diagnostics_private.report(uuid,jsonb) to authenticated;

create or replace function public.forma_report_diagnostics_v1(p_user_id uuid,p_report jsonb)
returns boolean language sql security invoker set search_path='' as $$
  select forma_diagnostics_private.report(p_user_id,p_report);
$$;
revoke all on function public.forma_report_diagnostics_v1(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.forma_report_diagnostics_v1(uuid,jsonb) to authenticated;

-- A privileged read has an independent server-side admin check. No email, password,
-- tokens, coordinates, steps counts, workout contents or raw logs leave this RPC.
create or replace function forma_diagnostics_private.admin_read()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if auth.uid() is null or not exists(select 1 from public.boss_users b where b.user_id=auth.uid()) then
    raise exception 'Forbidden' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(row_data order by row_data->>'name',row_data->>'id'),'[]'::jsonb)
  into result
  from (
    select jsonb_build_object(
      'id',u.id,
      'name',p.name,
      'last_sign_in_at',u.last_sign_in_at,
      'last_workout_received_at',(select max(s.created_at) from public.sessions s where s.user_id=u.id and s.confirmed),
      'last_steps_received_at',(select max(d.updated_at) from public.daily_steps d where d.user_id=u.id),
      'reports',coalesce((select jsonb_agg(r.report||jsonb_build_object('received_at',r.received_at) order by r.platform) from forma_diagnostics_private.reports r where r.user_id=u.id),'[]'::jsonb),
      'steps',coalesce((select jsonb_agg(jsonb_build_object('date',d.date,'source',
        case when d.source in ('health_connect','android_step_counter') then d.source else 'other' end,'updated_at',d.updated_at) order by d.date desc)
        from public.daily_steps d where d.user_id=u.id and d.date>=(now() at time zone 'Europe/Moscow')::date-13 and d.date<=(now() at time zone 'Europe/Moscow')::date),'[]'::jsonb)
    ) as row_data
    from auth.users u left join public.profiles p on p.id=u.id
  ) overview;
  return result;
end;
$$;
revoke all on function forma_diagnostics_private.admin_read() from public,anon,authenticated;
grant execute on function forma_diagnostics_private.admin_read() to authenticated;
create or replace function public.forma_admin_diagnostics_v1()
returns jsonb language sql stable security invoker set search_path='' as $$
  select forma_diagnostics_private.admin_read();
$$;
revoke all on function public.forma_admin_diagnostics_v1() from public,anon,authenticated;
grant execute on function public.forma_admin_diagnostics_v1() to authenticated;
commit;
