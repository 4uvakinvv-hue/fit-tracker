begin;
create table public.forma_challenge_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  challenge text not null check (challenge in ('gym','steps','bike','sobriety','vegetables')),
  mode text check (mode in ('strict','adaptive')),
  start_on date not null default ((now() at time zone 'Europe/Moscow')::date),
  stopped_on date,
  created_at timestamptz not null default now(),
  previous_id uuid,
  unique nulls not distinct (user_id,challenge,previous_id),
  unique (user_id,challenge,id),
  foreign key (user_id,challenge,previous_id) references public.forma_challenge_attempts (user_id,challenge,id) deferrable,
  days jsonb not null default '{}' check (jsonb_typeof(days)='object' and length(days::text)<=16000),
  revision integer not null default 0 check (revision>=0),
  check ((challenge='sobriety' and mode is not null) or (challenge<>'sobriety' and mode is null)),
  check (stopped_on is null or stopped_on>=start_on)
);
create index forma_challenge_attempts_owner on public.forma_challenge_attempts (user_id,start_on desc);

alter table public.forma_challenge_attempts enable row level security;
revoke all on public.forma_challenge_attempts from public, anon, authenticated;
grant select on public.forma_challenge_attempts to authenticated;
grant insert (id,challenge,mode,previous_id) on public.forma_challenge_attempts to authenticated;
grant update (days,revision,stopped_on) on public.forma_challenge_attempts to authenticated;

create policy forma_challenge_attempts_read on public.forma_challenge_attempts
  for select to authenticated using ((select auth.uid())=user_id);
create policy forma_challenge_attempts_start on public.forma_challenge_attempts
  for insert to authenticated with check ((select auth.uid())=user_id);
create policy forma_challenge_attempts_update on public.forma_challenge_attempts
  for update to authenticated using ((select auth.uid())=user_id)
  with check ((select auth.uid())=user_id);

-- Only an owner-bound baseline with explicitly entered weight can be added.
-- Existing baselines stay immutable for authenticated clients.
alter table public.forma100_baselines alter column user_id set default auth.uid();
alter table public.forma100_baselines alter column measured_on set default ((now() at time zone 'Europe/Moscow')::date);
alter table public.forma100_baselines alter column source set default 'manual';
grant insert (weight_kg) on public.forma100_baselines to authenticated;
create policy forma100_baseline_start_own on public.forma100_baselines
  for insert to authenticated with check ((select auth.uid())=user_id);
commit;
