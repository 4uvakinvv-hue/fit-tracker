-- Preserve series state across season boundaries without transferring old-season score.
CREATE OR REPLACE FUNCTION public.forma_user_series_count(p_user_id uuid, p_start date, p_end date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r record; v_streak integer:=0; v_prev date:=null; v_recovery date:=null; v_count integer:=0;
begin
  for r in select event_date from public.forma_active_days(p_user_id,'-infinity'::date,p_end) order by event_date loop
    if v_recovery is not null and r.event_date=v_recovery then
      v_recovery:=null;v_prev:=null;v_streak:=0;continue;
    elsif v_recovery is not null and r.event_date>v_recovery then
      v_recovery:=null;v_prev:=null;v_streak:=0;
    end if;
    if v_prev is not null and r.event_date=v_prev+1 then v_streak:=v_streak+1; else v_streak:=1; end if;
    v_prev:=r.event_date;
    if v_streak=6 then
      if r.event_date>=p_start then v_count:=v_count+1; end if;v_recovery:=r.event_date+1;v_prev:=null;v_streak:=0;
    end if;
  end loop;
  return v_count;
end;
$function$;

CREATE OR REPLACE FUNCTION public.forma_user_sport_points(p_user_id uuid, p_start date, p_end date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r record; v_score integer:=0; v_streak integer:=0; v_prev date:=null; v_recovery date:=null;
  v_anchor date:=null; v_gap integer:=0; v_penalty integer:=0; v_bonus integer:=0; v_recovery_activity boolean:=false;
begin
  for r in select * from public.forma_active_days(p_user_id,'-infinity'::date,p_end) order by event_date loop
    v_recovery_activity:=false;
    if v_recovery is not null and r.event_date=v_recovery then
      v_recovery_activity:=true;v_recovery:=null;v_prev:=null;v_streak:=0;v_anchor:=r.event_date;
    else
      if v_recovery is not null and r.event_date>v_recovery then
        v_anchor:=v_recovery;v_recovery:=null;v_prev:=null;v_streak:=0;
      end if;
      if v_anchor is not null then
        v_gap:=r.event_date-v_anchor;
        v_penalty:=greatest(v_gap-4,0);
        if v_penalty>0 then v_score:=greatest(0,v_score-v_penalty); end if;
      end if;
      if v_prev is not null and r.event_date=v_prev+1 then v_streak:=v_streak+1; else v_streak:=1; end if;
      v_prev:=r.event_date;v_anchor:=r.event_date;
    end if;
    v_bonus:=case when v_recovery_activity then 0 else greatest(v_streak-1,0) end;
    if r.event_date>=p_start then v_score:=v_score+5+v_bonus+coalesce(r.gps_bonus,0); end if;
    if not v_recovery_activity and v_streak=6 then
      v_recovery:=r.event_date+1;v_anchor:=v_recovery;v_prev:=null;v_streak:=0;
    end if;
  end loop;
  if coalesce(v_recovery,v_anchor) is not null then
    v_score:=greatest(0,v_score-greatest((p_end-coalesce(v_recovery,v_anchor))-3,0));
  end if;
  return v_score;
end;
$function$;

CREATE OR REPLACE FUNCTION public.member_point_events(p_user_id uuid, p_limit integer DEFAULT 10)
 RETURNS TABLE(event_date date, delta integer, reason text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r record; h record; v_start date:=public.forma_season_start(current_date); v_end date:=current_date;
  v_streak integer:=0; v_prev date:=null; v_recovery date:=null; v_anchor date:=null;
  v_gap integer:=0; v_sport_balance integer:=0; v_penalty integer:=0; v_applied integer:=0;
  v_streak_bonus integer:=0; v_order bigint:=0; v_events jsonb:='[]'::jsonb; v_recovery_activity boolean:=false;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  for r in select * from public.forma_active_days(p_user_id,'-infinity'::date,v_end) order by event_date loop
    v_recovery_activity:=false;
    if v_recovery is not null and r.event_date=v_recovery then
      v_recovery_activity:=true;v_recovery:=null;v_prev:=null;v_streak:=0;v_anchor:=r.event_date;
    else
      if v_recovery is not null and r.event_date>v_recovery then
        v_anchor:=v_recovery;v_recovery:=null;v_prev:=null;v_streak:=0;
      end if;
      if v_anchor is not null then
        v_gap:=r.event_date-v_anchor;v_penalty:=greatest(v_gap-4,0);v_applied:=least(v_sport_balance,v_penalty);
        if v_applied>0 then
          v_sport_balance:=v_sport_balance-v_applied;v_order:=v_order+1;
          v_events:=v_events||jsonb_build_array(jsonb_build_object('event_date',r.event_date,'delta',-v_applied,'reason','Пауза после трёх дней без активности','ord',v_order));
        end if;
      end if;
      if v_prev is not null and r.event_date=v_prev+1 then v_streak:=v_streak+1; else v_streak:=1; end if;
      v_prev:=r.event_date;v_anchor:=r.event_date;
    end if;

    if r.event_date<v_start then
      if not v_recovery_activity and v_streak=6 then v_recovery:=r.event_date+1;v_anchor:=v_recovery;v_prev:=null;v_streak:=0; end if;
      continue;
    end if;
    v_order:=v_order+1;
    v_events:=v_events||jsonb_build_array(jsonb_build_object(
      'event_date',r.event_date,'delta',5,
      'reason',case when v_recovery_activity then coalesce(r.label,'Активный день')||' · день восстановления' else coalesce(r.label,'Активный день') end,
      'ord',v_order
    ));
    v_sport_balance:=v_sport_balance+5;

    if not v_recovery_activity then
      v_streak_bonus:=greatest(v_streak-1,0);
      if v_streak_bonus>0 then
        v_order:=v_order+1;
        v_events:=v_events||jsonb_build_array(jsonb_build_object('event_date',r.event_date,'delta',v_streak_bonus,'reason','Серия: день '||v_streak||' из 6','ord',v_order));
        v_sport_balance:=v_sport_balance+v_streak_bonus;
      end if;
      if v_streak=6 then v_recovery:=r.event_date+1;v_anchor:=v_recovery;v_prev:=null;v_streak:=0; end if;
    end if;

    if coalesce(r.gps_bonus,0)>0 then
      v_order:=v_order+1;
      v_events:=v_events||jsonb_build_array(jsonb_build_object('event_date',r.event_date,'delta',r.gps_bonus,'reason','GPS-вело более 100 км · средняя ≤50 км/ч','ord',v_order));
      v_sport_balance:=v_sport_balance+r.gps_bonus;
    end if;
  end loop;

  if coalesce(v_recovery,v_anchor) is not null then
    v_penalty:=greatest((v_end-coalesce(v_recovery,v_anchor))-3,0);v_applied:=least(v_sport_balance,v_penalty);
    if v_applied>0 then
      v_order:=v_order+1;
      v_events:=v_events||jsonb_build_array(jsonb_build_object('event_date',v_end,'delta',-v_applied,'reason','Нет активности более трёх дней','ord',v_order));
    end if;
  end if;

  for h in select event_date,id,is_bonus from public.hookah_events where user_id=p_user_id and event_date between v_start and v_end order by event_date,id
  loop
    v_order:=v_order+1;
    v_events:=v_events||jsonb_build_array(jsonb_build_object(
      'event_date',h.event_date,'delta',case when h.is_bonus then 0 else -2 end,
      'reason',case when h.is_bonus then 'Бонусный кальян · 0 баллов' else 'Вредная привычка' end,'ord',v_order));
  end loop;

  return query select (e->>'event_date')::date,(e->>'delta')::integer,e->>'reason'
  from jsonb_array_elements(v_events)e
  order by (e->>'event_date')::date desc,(e->>'ord')::bigint desc
  limit greatest(1,least(coalesce(p_limit,10),50));
end;
$function$;
