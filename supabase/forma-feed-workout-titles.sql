begin;

-- Keep the existing RPC contract for web, installed apps and device notifications.
-- Only the public label is returned; the coach plan and session payload stay private.
create or replace function private.forma_coach_feed_title(plan_title text)
returns text
language sql
immutable
set search_path = ''
as $function$
  with title_parts as (
    select regexp_replace(lower(part),
      '\m(акцент\w*|дополнител\w*|доп\M|фокус\w*).*$', '') as part, position
    from regexp_split_to_table(coalesce(plan_title, ''), '[·:;|()]')
      with ordinality as parts(part, position)
  ),
  labels as (
    select position, case
      when part ~ '\m(фулл?[[:space:]-]*боди|full[[:space:]-]*body|полн(ое|ого)[[:space:]]+тел(о|а))\M'
      then 'Фуллбади'
      else (
        select string_agg(label, '-' order by first_match)
        from (
          select case
            when words[1] ~ '^груд' then 'Грудь'
            when words[1] ~ '^спин' then 'Спина'
            when words[1] ~ '^(ног|низ|квадрицепс)' then 'Ноги'
            when words[1] ~ '^(плеч|дельт)' then 'Дельты'
            when words[1] ~ '^бицепс' then 'Бицепс'
            when words[1] ~ '^трицепс' then 'Трицепс'
            when words[1] ~ '^ягодиц' then 'Ягодицы'
            when words[1] ~ '^рук' then 'Руки'
            else 'Верх тела'
          end as label, min(match_position) as first_match
          from regexp_matches(part,
            '\m(груд(ь|и)|спин(а|у|ы)|ног(и|ам)|низ( тела)?|квадрицепс(ы|ов)?|плеч(и|о|ей)|дельт(ы|а)?|бицепс(ы|а)?|трицепс(ы|а)?|ягодиц(ы|а)?|рук(и|а)|верх( тела)?)\M', 'g')
            with ordinality as matches(words, match_position)
          group by 1
        ) as groups
      )
    end as title
    from title_parts
  )
  select coalesce((select upper(left(title, 1)) || lower(substr(title, 2))
                   from labels where title is not null order by position limit 1), 'Тренировка от тренера');
$function$;

revoke all on function private.forma_coach_feed_title(text) from public;

create or replace function public.feed_recent(p_limit integer default 80)
returns table(id uuid, actor_id uuid, actor_name text, event_type text, activity_type text,
              session_id uuid, title text, payload jsonb, created_at timestamptz)
language sql
security definer
set search_path = ''
as $function$
  select e.id,e.actor_id,e.actor_name,e.event_type,e.activity_type,e.session_id,
    case when e.event_type = 'activity_saved' and e.activity_type = 'gym' then
      case when s.coach_plan_id is null then 'Тренировка'
           else private.forma_coach_feed_title(cp.title) end
    else e.title end,
    e.payload,e.created_at
  from (
    select fe.*, p.name as actor_name
    from public.feed_events fe join public.profiles p on p.id=fe.actor_id
    where auth.uid() is not null
    order by fe.created_at desc
    limit greatest(1,least(coalesce(p_limit,80),200))
  ) e
  left join public.sessions s
    on e.event_type = 'activity_saved' and e.activity_type = 'gym'
   and s.id = e.session_id and s.user_id = e.actor_id and s.type = 'gym'
  left join public.coach_workout_plans cp on cp.id = s.coach_plan_id and cp.user_id = s.user_id
  order by e.created_at desc;
$function$;

commit;
