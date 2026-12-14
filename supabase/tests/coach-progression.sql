DO $check$
DECLARE
 e jsonb:='{"exercise":"Жим штанги лёжа","sets":3,"weight":89}'::jsonb;
 r jsonb:='{"exercise":"Жим штанги лёжа","sets":3,"reps":8,"weight":89}'::jsonb;
 n jsonb;
BEGIN
 n:=private.forma_progression_next(e,r,'medium',3,true);
 IF n->>'weight' IS DISTINCT FROM '89' OR n->>'startReps' IS DISTINCT FROM '9'
    OR n->>'reps' IS DISTINCT FROM '8–10' THEN
   RAISE EXCEPTION 'FORMA medium repeat test failed';
 END IF;
 n:=private.forma_progression_next(e,r||'{"reps":10}'::jsonb,'medium',3,true);
 IF n->>'weight' IS DISTINCT FROM '94' OR n->>'startReps' IS DISTINCT FROM '8' THEN
   RAISE EXCEPTION 'FORMA medium load step test failed';
 END IF;
 e:='{"exercise":"Жим ногами","sets":3,"weight":300}'::jsonb;
 r:=e||'{"reps":7}'::jsonb;
 n:=private.forma_progression_next(e,r,'heavy',3,true);
 IF n->>'weight' IS DISTINCT FROM '310' OR n->>'startReps' IS DISTINCT FROM '5'
    OR n->>'reps' IS DISTINCT FROM '5–7' THEN
   RAISE EXCEPTION 'FORMA knee-press threshold test failed';
 END IF;
 IF has_function_privilege('authenticated','private.forma_progression_next(jsonb,jsonb,text,integer,boolean)','EXECUTE') THEN
   RAISE EXCEPTION 'FORMA helper grant changed';
 END IF;
END
$check$;
