# FORMA: isolated database verification (23.12.2026)

This is a staging-only migration. No production schema or data changes and no
production load tests were performed. The fixture uses synthetic UUIDs, names,
workouts and steps; it reproduces the relevant table columns, rules, visible
constraints, RLS policy shape, indexes and current scoring functions. It does
not reproduce the private coach cycle, a live PostgREST gateway, device network
conditions, or production observability.

## Reproduce

Install the pinned PGlite 0.3.14 into an isolated location, not the application:

```sh
npm install --prefix /tmp/forma-pg --no-save --no-audit @electric-sql/pglite@0.3.14
export FORMA_PGLITE_MODULE=/tmp/forma-pg/node_modules/@electric-sql/pglite/dist/index.js
node tests/db-stability.integration.mjs
node tests/db-stability.benchmark.mjs
```

The integration test covered SQL parsing and application, mixed INSERT/UPDATE
step batch (one recalculation), duplicate/no-op timestamp, source priority and
older same-source observations, manual-verification protection, authoritative
response rows and RLS account isolation; transactional workout with stable ID,
same-ID retry, immutable date/type, later calendar edit preservation, forced
calendar failure with rollback of session and feed; transactional GPS event,
expedition days exact once/conflict and low-step walk calendar status; score
parity vs old canonical scoring, empty deferred internal queue and anonymous
RPC rejection. Three simultaneously scheduled same-ID saves and step batches
were submitted using Promise.all; PGlite serializes its single engine, so this
is a retry-ordering test, not a multi-connection concurrency guarantee.

## Sequential population benchmark

Four fresh synthetic databases with 30 step records and 7 workouts per member,
production-relevant secondary indexes and identical three-row before/after
step update inputs. PGlite 0.3.14 runs locally in WASM; one elapsed-time sample
per case, rounded milliseconds, with potential warm/cold differences.

| Synthetic members | Legacy no-op 3 rows | New RPC no-op 3 rows | Legacy changed 3 rows | New RPC changed 3 rows | Legacy leaderboard only | New members bundle | New core |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 10 | 38 | 7 | 40 | 5 | 32 | 24 | 2 |
| 100 | 323 | 3 | 282 | 3 | 178 | 153 | 2 |
| 500 | 1203 | 3 | 1437 | 4 | 689 | 864 | 3 |
| 1000 | 2713 | 5 | 3293 | 4 | 1502 | 1560 | 4 |

For the unchanged batch the legacy statement wrote 3 rows and invoked the
legacy row trigger 3 times; the new RPC wrote 0 rows and performed 0
recalculations. A changed batch returns 3 changed rows and schedules one
member-specific recalculation (old trigger: 3 recalculations via all-member
period scores). The members bundle includes leaderboard, avatars and latest
activity, so its elapsed time is not a like-for-like comparison with the old
leaderboard alone. The 1000-member result still indicates the leaderboard as
a likely next bottleneck.

These are isolated **sequential** timings, not production latency, HTTP traffic,
network volume or 1000 concurrently connected devices. Staging with real
PostgreSQL/PostgREST, parallel clients, real coach integration, indexes/plans
and Android hardware checks must precede publication. Core currently preserves
the entire personal session history: history paging/deletion reconciliation
has not been implemented. The current point event ledger remains authoritative;
a separate exact historical refund/adjustment audit has not been implemented.

## Migration boundaries

- RPCs: `forma_sync_core(p_since)`, `forma_sync_members()`,
  `forma_sync_daily_steps(p_rows)`, and
  `forma_save_workout(p_row,p_queued_at,p_expedition_days,p_emit_gps_finish)`.
  RLS and pre-existing direct REST routes are preserved, and all new public
  entry points are security invoker, authenticated only.
- Legacy direct step writes keep their row API, but do not change timestamps of
  equal source/value or replace verified higher-priority snapshots. Existing
  step row trigger is replaced with statement-level transition tables and a
  private per-transaction/user deduplicated deferred recalculation.
- Session `created_at` is server receipt; additive `client_saved_at` is local
  queue time; actual `date` remains distinct and `edited_at` unchanged.
  Existing coaching and ordinary session-feed triggers remain active.
  New clients request GPS feed atomically only on a newly inserted session;
  legacy GPS events without session links cannot safely be deduplicated by
  fuzzy matching.
- Staging apply should inspect the live function signatures, grants,
  restrictive coach policies and migration rollback. Do not run stress tests
  or publish the branch against live users until owner approval.
