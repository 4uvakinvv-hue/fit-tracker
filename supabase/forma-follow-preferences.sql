
create table if not exists private.forma_follow_preferences(
 follower_id uuid not null references public.profiles(id) on delete cascade,
 followed_id uuid not null references public.profiles(id) on delete cascade,
 enabled boolean not null default true,
 updated_at timestamptz not null default now(),
 primary key(follower_id,followed_id),
 check(follower_id<>followed_id)
);
alter table private.forma_follow_preferences enable row level security;
revoke all on table private.forma_follow_preferences from public,anon,authenticated;

create or replace function public.forma_list_following() returns uuid[]
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then raise insufficient_privilege;end if;
 return coalesce((select array_agg(f.followed_id order by f.followed_id) from private.forma_follow_preferences f where f.follower_id=auth.uid() and f.enabled),array[]::uuid[]);
end;
$$;
revoke all on function public.forma_list_following() from public,anon;
grant execute on function public.forma_list_following() to authenticated,service_role;

create or replace function public.forma_set_follow(p_actor uuid,p_enabled boolean) returns uuid[]
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise insufficient_privilege;end if;
 if p_actor is null or p_actor=auth.uid() or p_enabled is null or not exists(select 1 from public.profiles p where p.id=p_actor) then raise exception 'invalid follow target';end if;
 insert into private.forma_follow_preferences(follower_id,followed_id,enabled) values(auth.uid(),p_actor,p_enabled)
 on conflict(follower_id,followed_id) do update set enabled=excluded.enabled,updated_at=now();
 return coalesce((select array_agg(f.followed_id order by f.followed_id) from private.forma_follow_preferences f where f.follower_id=auth.uid() and f.enabled),array[]::uuid[]);
end;
$$;
revoke all on function public.forma_set_follow(uuid,boolean) from public,anon;
grant execute on function public.forma_set_follow(uuid,boolean) to authenticated,service_role;

-- New clients count notifications only from followed members. Existing clients use original RPC until upgraded.
create or replace function public.forma_feed_unread_followed() returns integer
language plpgsql stable security definer set search_path='' as $$
declare v_last timestamptz;v_new boolean:=true;v_gps boolean:=true;v_activity boolean:=true;v_count integer;
begin
 if auth.uid() is null then return 0;end if;
 select fs.last_seen_at into v_last from public.feed_user_state fs where fs.user_id=auth.uid();
 v_last:=coalesce(v_last,now()-interval '7 days');
 select ns.inapp_new_user,ns.inapp_gps,ns.inapp_activity into v_new,v_gps,v_activity from public.notification_settings ns where ns.user_id=auth.uid();
 v_new:=coalesce(v_new,true);v_gps:=coalesce(v_gps,true);v_activity:=coalesce(v_activity,true);
 select count(*)::integer into v_count from public.feed_events e where e.created_at>v_last and e.actor_id<>auth.uid()
  and private.forma_feed_visible(e.actor_id)
  and (e.activity_type is distinct from 'steps' or exists(select 1 from public.daily_steps d where d.user_id=e.actor_id and d.steps>=15000 and private.forma_step_feed_id(d.user_id,d.date)=e.id))
  and ((e.event_type='new_user' and v_new) or
     (exists(select 1 from private.forma_follow_preferences f where f.follower_id=auth.uid() and f.followed_id=e.actor_id and f.enabled)
      and ((e.event_type in ('gps_started','gps_finished') and v_gps) or (e.event_type='activity_saved' and v_activity))));
 return coalesce(v_count,0);
end;
$$;
revoke all on function public.forma_feed_unread_followed() from public,anon;
grant execute on function public.forma_feed_unread_followed() to authenticated,service_role;
