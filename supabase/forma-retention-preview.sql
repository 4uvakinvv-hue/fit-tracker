-- Read-only retention preview. No account is archived or deleted by this migration.
-- Owner-only via service_role; do not expose activity counts and retention candidates.
create or replace function public.forma_retention_preview(p_today date default current_date)
returns table(user_id uuid,active_days bigint,last_earned_on date,action text,archive_due date,purge_due date)
language sql security definer set search_path='' as $$
  with eligible as (
    select p.id,count(a.event_date) as days,
      coalesce(max(a.event_date),(p.joined_at at time zone 'Europe/Moscow')::date) as last_day
    from public.profiles p
    left join lateral public.forma_active_days(p.id,(p.joined_at at time zone 'Europe/Moscow')::date,p_today) a on true
    where not exists(select 1 from public.boss_users b where b.user_id=p.id)
    group by p.id,p.joined_at
  )
  select e.id,e.days,e.last_day,
    case when e.days<5 then 'purge_after_review'
         when p_today>=(e.last_day+interval '3 months'+interval '1 year')::date then 'purge_archive_after_review'
         else 'archive_after_review' end,
    (e.last_day+interval '3 months')::date,
    case when e.days>=5 then (e.last_day+interval '3 months'+interval '1 year')::date else (e.last_day+interval '3 months')::date end
  from eligible e where p_today>=(e.last_day+interval '3 months')::date;
$$;
revoke all on function public.forma_retention_preview(date) from public,anon,authenticated;
grant execute on function public.forma_retention_preview(date) to service_role;
