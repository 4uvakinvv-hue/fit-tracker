-- Run against the same PostgreSQL functions as production. Creates no rows.
with recursive episodes(day,roster) as (
  select 1,private.forma100_virtual_day(1,'[]')
  union all
  select day+1,private.forma100_virtual_day(day+1,roster) from episodes where day<100
), events as (
  select day,entry from episodes cross join lateral jsonb_array_elements(roster) entry
), previous as (
  select *,lag(entry) over (partition by entry->>'id' order by day) predecessor from events
)
select count(*) scenes,count(distinct entry->>'id') actors,count(distinct entry->>'event') distinct_events,
  count(*) filter (where entry->>'phase'='start') started_arcs,
  count(*) filter (where entry->>'phase'='end') ended_arcs,
  count(*) filter (where entry->>'phase'='exchange') exchanges,
  count(*) filter (where entry->>'phase'='continue' and entry->>'arc_id' is distinct from predecessor->>'arc_id')
  + count(*) filter (where entry->>'phase'='recover' and predecessor->>'phase' is distinct from 'end')
  + count(*) filter (where entry->>'phase'='exchange' and entry->>'interaction'=entry->>'id') continuity_errors
from previous;
