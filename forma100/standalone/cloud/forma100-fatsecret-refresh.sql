-- Reuse the existing FatSecret schedule credential and connection.
-- Run only for enrolled FORMA 100% accounts and only until a fresh Moscow-day
-- snapshot exists. The existing hourly FORMA schedule is unaffected.
select cron.schedule('forma100-fatsecret-after-midnight','0,30 21-23 * * *',$job$
  select net.http_post(
    url:='https://osxxmmutwehabkvylkki.supabase.co/functions/v1/fatsecret',
    headers:=jsonb_build_object('Content-Type','application/json','X-Forma-Schedule',secret.decrypted_secret),
    body:=jsonb_build_object('action','sync','user_id',f.user_id),timeout_milliseconds:=120000
  )
  from public.forma100_baselines b
  join public.fatsecret_connections f using(user_id)
  cross join lateral (select decrypted_secret from vault.decrypted_secrets where name='forma_fatsecret_schedule' limit 1) secret
  where f.access_cipher is not null
    and (now() at time zone 'Europe/Moscow')::date between b.measured_on+1 and b.measured_on+100
    and (f.last_attempt_at is null or f.last_attempt_at<now()-interval '30 minutes')
    and not exists (
      select 1 from public.fatsecret_diary_cache c where c.user_id=f.user_id and c.expires_at>now()
        and (c.fetched_at at time zone 'Europe/Moscow')::date=(now() at time zone 'Europe/Moscow')::date
    )
  limit 10;
$job$);
