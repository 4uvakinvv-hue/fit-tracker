-- FORMA owner-only Chrome/PWA Web Push. No provider account or service token.
-- No raw device endpoint or private key is exposed to anon/authenticated clients.
create table if not exists private.forma_web_push_config (
  singleton boolean primary key default true check(singleton),
  signing_secret text not null default (gen_random_uuid()::text || gen_random_uuid()::text),
  public_key text,
  private_key text,
  last_worker_ts bigint not null default 0
);
insert into private.forma_web_push_config(singleton) values(true) on conflict do nothing;
create table if not exists private.forma_web_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  endpoint text not null unique,
  p256dh text not null,
  auth_key text not null,
  enabled boolean not null default true,
  subscribed_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  last_test_at timestamptz
);
create index if not exists forma_web_push_sub_user on private.forma_web_push_subscriptions(user_id) where enabled;
create table if not exists private.forma_web_push_deliveries (
  notification_id uuid not null references public.admin_notifications(id) on delete cascade,
  subscription_id uuid not null references private.forma_web_push_subscriptions(id) on delete cascade,
  state text not null default 'pending' check(state in ('pending','sending','sent','failed')),
  attempts integer not null default 0 check(attempts between 0 and 4),
  next_at timestamptz not null default now(),
  lease uuid,
  primary key(notification_id,subscription_id)
);
alter table private.forma_web_push_config enable row level security;
alter table private.forma_web_push_subscriptions enable row level security;
alter table private.forma_web_push_deliveries enable row level security;
revoke all on private.forma_web_push_config,private.forma_web_push_subscriptions,private.forma_web_push_deliveries from public,anon,authenticated;

create or replace function public.forma_web_push_keys(p_public text default null,p_private text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c private.forma_web_push_config%rowtype;
begin
  if p_public is not null and p_private is not null then
    if p_public !~ '^[A-Za-z0-9_-]{87}$' or p_private !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'invalid VAPID key'; end if;
    update private.forma_web_push_config set public_key=p_public,private_key=p_private where singleton and public_key is null;
  end if;
  select * into c from private.forma_web_push_config where singleton;
  return jsonb_build_object('publicKey',c.public_key,'privateKey',c.private_key);
end;
$$;

create or replace function public.forma_web_push_device(p_action text,p_user uuid,p_session uuid,p_endpoint text,p_p256dh text default null,p_auth text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d private.forma_web_push_subscriptions%rowtype; run_test boolean := false;
begin
  if not exists(select 1 from public.boss_users where user_id=p_user)
    or not exists(select 1 from auth.sessions where id=p_session and user_id=p_user and (not_after is null or not_after>now())) then
    return jsonb_build_object('active',false,'error','not_authorized');
  end if;
  if p_endpoint is null or length(p_endpoint)>2048 or p_endpoint !~ '^https://fcm[.]googleapis[.]com/fcm/send/[A-Za-z0-9:_-]+$' then
    return jsonb_build_object('active',false,'error','unsupported_endpoint');
  end if;
  select * into d from private.forma_web_push_subscriptions where endpoint=p_endpoint for update;
  if p_action='disable' then
    update private.forma_web_push_subscriptions set enabled=false where endpoint=p_endpoint and user_id=p_user;
    return jsonb_build_object('active',false);
  end if;
  if p_action='status' then
    if d.id is not null and d.user_id=p_user and d.session_id=p_session and d.enabled then
      update private.forma_web_push_subscriptions set last_seen=now() where id=d.id;
      return jsonb_build_object('active',true);
    end if;
    return jsonb_build_object('active',false);
  end if;
  if p_action<>'register' or p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{87}$' or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{22}$' then
    return jsonb_build_object('active',false,'error','invalid_subscription');
  end if;
  -- Serialize registrations for the same owner. No unbounded subscription creation.
  perform pg_advisory_xact_lock(hashtextextended(p_user::text,0));
  if d.id is not null and d.user_id<>p_user then
    return jsonb_build_object('active',false,'error','subscription_owned_by_other_account');
  end if;
  if (d.id is null or not d.enabled) and
    (select count(*) from private.forma_web_push_subscriptions where user_id=p_user and enabled)>=8 then
    return jsonb_build_object('active',false,'error','device_limit');
  end if;
  run_test := d.id is null or d.last_test_at is null or d.last_test_at<now()-interval '2 minutes';
  insert into private.forma_web_push_subscriptions(user_id,session_id,endpoint,p256dh,auth_key,last_test_at)
    values(p_user,p_session,p_endpoint,p_p256dh,p_auth,case when run_test then now() else null end)
  on conflict(endpoint) do update set
    session_id=excluded.session_id,p256dh=excluded.p256dh,auth_key=excluded.auth_key,enabled=true,last_seen=now(),
    subscribed_at=case when not private.forma_web_push_subscriptions.enabled or private.forma_web_push_subscriptions.session_id<>excluded.session_id then now() else private.forma_web_push_subscriptions.subscribed_at end,
    last_test_at=case when run_test then now() else private.forma_web_push_subscriptions.last_test_at end
    where private.forma_web_push_subscriptions.user_id=p_user;
  if not found then return jsonb_build_object('active',false,'error','subscription_owned_by_other_account'); end if;
  return jsonb_build_object('active',true,'test',run_test);
end;
$$;

create or replace function public.forma_web_push_claim(p_ts bigint,p_signature text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c private.forma_web_push_config%rowtype; claimed jsonb;
begin
  if p_ts is null or abs(extract(epoch from now())-p_ts)>120 or p_signature is null or length(p_signature)<>64 then return null; end if;
  select * into c from private.forma_web_push_config where singleton for update;
  if p_ts<=c.last_worker_ts or p_signature<>encode(extensions.hmac('forma-web-push-v1:'||p_ts::text,c.signing_secret,'sha256'),'hex') then return null; end if;
  update private.forma_web_push_config set last_worker_ts=p_ts where singleton;
  if c.public_key is null or c.private_key is null then return jsonb_build_object('rows','[]'::jsonb); end if;
  insert into private.forma_web_push_deliveries(notification_id,subscription_id)
  select n.id,s.id from public.admin_notifications n
  join private.forma_web_push_subscriptions s on s.user_id=n.recipient_user_id
  join public.boss_users b on b.user_id=s.user_id
  join auth.sessions a on a.id=s.session_id and a.user_id=s.user_id
  where s.enabled and s.last_seen>now()-interval '60 days' and (a.not_after is null or a.not_after>now())
    and n.read_at is null and n.created_at>=s.subscribed_at and n.created_at>now()-interval '24 hours'
  on conflict do nothing;
  with due as (
    select d.notification_id,d.subscription_id
    from private.forma_web_push_deliveries d
    join private.forma_web_push_subscriptions s on s.id=d.subscription_id
    join public.admin_notifications n on n.id=d.notification_id and n.recipient_user_id=s.user_id
    join public.boss_users b on b.user_id=s.user_id
    join auth.sessions a on a.id=s.session_id and a.user_id=s.user_id
    where d.state in ('pending','sending') and d.next_at<=now() and d.attempts<4
      and s.enabled and s.last_seen>now()-interval '60 days' and (a.not_after is null or a.not_after>now())
      and n.read_at is null and n.created_at>=s.subscribed_at and n.created_at>now()-interval '24 hours'
    order by d.next_at,d.notification_id
    limit 10 for update of d skip locked
  ), taken as (
    update private.forma_web_push_deliveries d
      set state='sending',attempts=d.attempts+1,next_at=now()+interval '2 minutes',lease=gen_random_uuid()
    from due where d.notification_id=due.notification_id and d.subscription_id=due.subscription_id
    returning d.notification_id,d.subscription_id,d.lease
  )
  select coalesce(jsonb_agg(jsonb_build_object('notificationId',t.notification_id,'subscriptionId',t.subscription_id,'lease',t.lease,
    'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth_key)),'[]'::jsonb)
    into claimed from taken t join private.forma_web_push_subscriptions s on s.id=t.subscription_id;
  return jsonb_build_object('publicKey',c.public_key,'privateKey',c.private_key,'rows',claimed);
end;
$$;

create or replace function public.forma_web_push_finish(p_notification uuid,p_subscription uuid,p_lease uuid,p_result text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_result not in ('accepted','invalid','retry','rejected') then raise exception 'invalid result'; end if;
  update private.forma_web_push_deliveries set
    state=case when p_result='accepted' then 'sent' when p_result='retry' and attempts<4 then 'pending' else 'failed' end,
    next_at=now()+make_interval(mins=>least(30,attempts*2)),lease=null
    where notification_id=p_notification and subscription_id=p_subscription and lease=p_lease and state='sending';
  if found and p_result='invalid' then
    update private.forma_web_push_subscriptions set enabled=false where id=p_subscription;
  end if;
end;
$$;

-- Cron signs only a short-lived, single-use timestamp; no service key enters pg_net.
create or replace function private.forma_web_push_tick()
returns void language plpgsql security definer set search_path='' as $$
declare c private.forma_web_push_config%rowtype; ts bigint;
begin
  select * into c from private.forma_web_push_config where singleton;
  if c.public_key is null or not exists(
    select 1 from public.admin_notifications n
    join private.forma_web_push_subscriptions s on s.user_id=n.recipient_user_id and s.enabled
    join public.boss_users b on b.user_id=s.user_id
    join auth.sessions a on a.id=s.session_id and a.user_id=s.user_id
    left join private.forma_web_push_deliveries d on d.notification_id=n.id and d.subscription_id=s.id
    where n.read_at is null and n.created_at>=s.subscribed_at and n.created_at>now()-interval '24 hours'
      and s.last_seen>now()-interval '60 days' and (a.not_after is null or a.not_after>now())
      and (d.notification_id is null or (d.state in ('pending','sending') and d.attempts<4 and d.next_at<=now()))
  ) then return; end if;
  ts:=floor(extract(epoch from now()))::bigint;
  perform net.http_post(
    url:='https://osxxmmutwehabkvylkki.supabase.co/functions/v1/forma-web-push',
    headers:=jsonb_build_object('Content-Type','application/json'),
    body:=jsonb_build_object('action','dispatch','ts',ts,'signature',encode(extensions.hmac('forma-web-push-v1:'||ts::text,c.signing_secret,'sha256'),'hex')),
    timeout_milliseconds:=15000
  );
end;
$$;

revoke all on function public.forma_web_push_keys(text,text),public.forma_web_push_device(text,uuid,uuid,text,text,text),public.forma_web_push_claim(bigint,text),public.forma_web_push_finish(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.forma_web_push_keys(text,text),public.forma_web_push_device(text,uuid,uuid,text,text,text),public.forma_web_push_claim(bigint,text),public.forma_web_push_finish(uuid,uuid,uuid,text) to service_role;
revoke all on function private.forma_web_push_tick() from public,anon,authenticated;
select cron.schedule('forma-owner-web-push','* * * * *','select private.forma_web_push_tick();');
