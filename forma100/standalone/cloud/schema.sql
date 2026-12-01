-- Apply only in a separate Supabase project. This file contains no credentials.
create table public.recompot_programs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 30),
  starts_on date not null,
  zone text not null default 'Europe/Moscow',
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);
create table public.recompot_entries (
  program_id uuid not null,
  user_id uuid not null,
  day date not null,
  source text not null check (source in ('manual','fatsecret')),
  info jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (program_id, day, source),
  foreign key (program_id, user_id) references public.recompot_programs(id, user_id) on delete cascade
);
create table public.recompot_workouts (
  program_id uuid not null,
  user_id uuid not null,
  external_id text not null,
  performed_on date not null,
  cycle text not null check (cycle in ('light','medium','heavy')),
  primary key (program_id, external_id),
  foreign key (program_id, user_id) references public.recompot_programs(id, user_id) on delete cascade
);
create table public.recompot_messages (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null,
  user_id uuid not null,
  role text not null check (role in ('user','curator')),
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now(),
  foreign key (program_id, user_id) references public.recompot_programs(id, user_id) on delete cascade
);
create table public.recompot_reports (
  program_id uuid not null,
  user_id uuid not null,
  day date not null,
  input_revision text not null,
  body jsonb not null,
  generated_at timestamptz not null default now(),
  primary key (program_id, day),
  foreign key (program_id, user_id) references public.recompot_programs(id, user_id) on delete cascade
);

do $$
declare table_name text;
begin
  foreach table_name in array array['recompot_programs','recompot_entries','recompot_workouts','recompot_messages','recompot_reports']
  loop
    execute format('alter table public.%I enable row level security',table_name);
    execute format('revoke all on table public.%I from anon, authenticated',table_name);
    execute format('grant select on table public.%I to authenticated',table_name);
    execute format('grant select,insert,update,delete on table public.%I to service_role',table_name);
    execute format('create policy read_own on public.%I for select to authenticated using ((select auth.uid()) = user_id)',table_name);
  end loop;
end $$;
grant insert,update,delete on public.recompot_programs to authenticated;
grant insert,update,delete on public.recompot_entries to authenticated;
grant insert on public.recompot_messages to authenticated;
create policy edit_program on public.recompot_programs for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy insert_manual on public.recompot_entries for insert to authenticated
  with check ((select auth.uid()) = user_id and source = 'manual');
create policy update_manual on public.recompot_entries for update to authenticated
  using ((select auth.uid()) = user_id and source = 'manual')
  with check ((select auth.uid()) = user_id and source = 'manual');
create policy remove_manual on public.recompot_entries for delete to authenticated
  using ((select auth.uid()) = user_id and source = 'manual');
create policy create_message on public.recompot_messages for insert to authenticated
  with check ((select auth.uid()) = user_id and role = 'user');

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('recompot-start-photos','recompot-start-photos',false,5242880,array['image/jpeg','image/png','image/webp']);
create policy recompot_photo_owner on storage.objects for all to authenticated
  using (bucket_id = 'recompot-start-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'recompot-start-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create schema recompot_internal;
revoke all on schema recompot_internal from public, anon, authenticated;
grant usage on schema recompot_internal to service_role;
create table recompot_internal.jobs (
  program_id uuid not null references public.recompot_programs(id) on delete cascade,
  day date not null,
  task text not null check (task in ('report','telegram')),
  status text not null default 'queued' check (status in ('queued','working','done','failed','uncertain')),
  attempts int not null default 0 check (attempts >= 0),
  available_at timestamptz not null default now(),
  lease_until timestamptz,
  last_error_code text,
  primary key (program_id,day,task)
);
alter table recompot_internal.jobs enable row level security;
grant select,insert,update,delete on recompot_internal.jobs to service_role;
create index recompot_jobs_ready on recompot_internal.jobs(available_at) where status = 'queued';

-- Called by pg_cron in the isolated project after the worker is configured.
create function recompot_internal.enqueue_reports(at_time timestamptz default now())
returns integer language sql security invoker set search_path = '' as $$
  with eligible as (
    select id, (at_time at time zone zone)::date - 1 as report_day, starts_on
    from public.recompot_programs
    where zone in (select name from pg_catalog.pg_timezone_names)
  ), inserted as (
    insert into recompot_internal.jobs (program_id,day,task)
    select id,report_day,'report' from eligible
    where report_day between starts_on and starts_on + 99
    on conflict do nothing returning 1
  )
  select count(*)::integer from inserted
$$;
revoke all on function recompot_internal.enqueue_reports(timestamptz) from public;
grant execute on function recompot_internal.enqueue_reports(timestamptz) to service_role;

create function recompot_internal.claim_job()
returns setof recompot_internal.jobs language sql security invoker set search_path = '' as $$
  with candidate as (
    select program_id, day, task from recompot_internal.jobs
    where available_at <= now() and (
      status = 'queued' or (task = 'report' and status = 'working' and lease_until <= now())
    )
    order by available_at, program_id, day, task
    for update skip locked limit 1
  )
  update recompot_internal.jobs j set status = 'working', attempts = attempts+1, lease_until = now() + interval '5 minutes'
  from candidate c where (j.program_id,j.day,j.task) = (c.program_id,c.day,c.task)
  returning j.*
$$;
revoke all on function recompot_internal.claim_job() from public;
grant execute on function recompot_internal.claim_job() to service_role;
