-- Keep frozen rank/points and historic labels, recording identities only in a private map.
-- This migration does not remove any account or change any historic label.
begin;

create table if not exists private.forma_season_archive_identity (
  season_start date not null,
  rank integer not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (season_start,rank),
  unique (season_start,user_id),
  foreign key (season_start,rank)
    references public.season_top5_archive(season_start,rank) on delete cascade
);
alter table private.forma_season_archive_identity enable row level security;
revoke all on private.forma_season_archive_identity from public, anon, authenticated, service_role;
create index if not exists forma_season_archive_identity_user
  on private.forma_season_archive_identity(user_id);

-- Only this known legacy season is eligible for a backfill. Corroborate every
-- named row by its unique score, computed rank and the current or signup name.
-- No names, UUIDs, or other user data are hard-coded, emitted, or modified.
do $backfill$
declare missing_count integer; legacy_count integer;
begin
  lock table public.season_top5_archive in share row exclusive mode;
  select count(*) into legacy_count from public.season_top5_archive
    where season_start=date '2026-09-01';
  if legacy_count not in (0,2) then
    raise exception 'Unexpected September season archive size; no changes committed';
  end if;
  with ranked as (
    select s.*,row_number() over(order by s.points desc,s.joined_at asc,s.name asc)::int as rank
    from public.forma_period_scores(date '2026-09-01',date '2026-11-30') s
  ), candidates as (
    select a.season_start,a.rank,r.id as user_id
    from public.season_top5_archive a
    join ranked r on r.rank=a.rank and r.points=a.points
    join auth.users u on u.id=r.id
    where a.season_start=date '2026-09-01'
      and a.member_name <> 'Удалённый участник'
      and lower(btrim(a.member_name)) in (lower(btrim(r.name)),lower(btrim(u.raw_user_meta_data->>'name')))
  ), unambiguous as (
    select season_start,rank,user_id from (
      select c.*,count(*) over(partition by season_start,rank) as rank_matches,
        count(*) over(partition by season_start,user_id) as user_matches
      from candidates c
    ) q where rank_matches=1 and user_matches=1
  )
  insert into private.forma_season_archive_identity(season_start,rank,user_id)
    select season_start,rank,user_id from unambiguous
    on conflict do nothing;

  select count(*) into missing_count
    from public.season_top5_archive a
    where a.season_start=date '2026-09-01' and a.member_name <> 'Удалённый участник'
      and not exists(select from private.forma_season_archive_identity m
          where m.season_start=a.season_start and m.rank=a.rank);
  if missing_count<>0 then
    raise exception 'September season archive backfill has unresolved attribution; no changes committed';
  end if;
end
$backfill$;

create or replace function private.forma_anonymize_deleted_season_archive()
returns trigger language plpgsql security definer set search_path = '' as $trigger$
begin
  update public.season_top5_archive a set member_name='Удалённый участник'
    from private.forma_season_archive_identity m
    where m.user_id=old.id and m.season_start=a.season_start and m.rank=a.rank;
  return old; -- FK cascade removes this user's private map rows in the same transaction.
end
$trigger$;
revoke all on function private.forma_anonymize_deleted_season_archive() from public, anon, authenticated, service_role;
drop trigger if exists forma_anonymize_deleted_season_archive on auth.users;
create trigger forma_anonymize_deleted_season_archive
  before delete on auth.users for each row execute function private.forma_anonymize_deleted_season_archive();

-- Preserve the existing private writer API and ranking/snapshot scope.
-- Never recompute an existing snapshot: a retry cannot reassign ranks or
-- restore an anonymized label. Writer access is still postgres/service_role only.
create or replace function public.archive_previous_forma_season()
returns void language plpgsql security definer set search_path = ''
as $archive$
declare
  current_start date;
  previous_start date;
  previous_end date;
begin
  current_start:=public.forma_season_start(current_date);
  if current_date<>current_start then return; end if;
  previous_start:=(current_start-interval '3 months')::date;
  previous_end:=current_start-1;

  perform pg_catalog.pg_advisory_xact_lock(1537580913,(previous_start-date '2000-01-01'));
  if exists(select from public.season_top5_archive a where a.season_start=previous_start) then return; end if;

  with ranked as (
    select s.*,row_number() over(order by s.points desc,s.joined_at asc,s.name asc)::int as rank
    from public.forma_period_scores(previous_start,previous_end) s
  ), top5 as (
    select r.id,r.name,r.points,r.rank from ranked r where r.points>0 order by r.rank limit 5
  ), result as (
    select t.id,t.name,t.points,t.rank from top5 t
    union all
    select r.id,r.name,r.points,r.rank from ranked r
    where r.id=auth.uid() and not exists(select 1 from top5 t where t.id=r.id)
  ), archive_rows as (
    insert into public.season_top5_archive(season_start,rank,member_name,points)
      select previous_start,r.rank,r.name,r.points from result r
      on conflict (season_start,rank) do nothing
      returning season_start,rank
  )
  insert into private.forma_season_archive_identity(season_start,rank,user_id)
    select a.season_start,a.rank,r.id from archive_rows a join result r on r.rank=a.rank;
end
$archive$;
revoke all on function public.archive_previous_forma_season() from public, anon, authenticated;
grant execute on function public.archive_previous_forma_season() to service_role;
commit;
