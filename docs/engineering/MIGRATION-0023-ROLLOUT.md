# Migration 0023 — separate rollout checklist

- **Status**: PERFORMED on QA and dogfood (2026-12-18), both PASS — see the
  result record at the end. Each environment had its own explicit owner
  approval; merging PR #11 (`c82af51`) was never approval to migrate a
  database. The ADR-0012 C3 gate below is therefore met.
- **Migration**: `packages/database/drizzle/0023_slippery_selene.sql`. It
  creates `performed_exercises_workout_session_id_idx` (btree on
  `app.performed_exercises.workout_session_id`) with
  `SET LOCAL lock_timeout = '5s'`. It is index-only: no table or data change.
- **Why separate**: the owner required a separate rollout of the index
  migration (M0 decision summary §8, item 18). ADR-0012 C3 adds the gate
  below.
- **Gate (ADR-0012 C3)**: no M1 database migration enters a release until
  steps 1–13 have passed on **both** the QA database and the dogfood
  database, and the result is recorded here.
- **Environments, in order**: 1. QA database → 2. dogfood database. No
  production database exists yet, and the repository has no deployment
  workflow.

## Expected operational impact

- `CREATE INDEX` (not `CONCURRENTLY`, because Drizzle runs migrations in one
  transaction) takes a SHARE lock on `performed_exercises`: **reads
  continue, writes to that table wait** until the build ends.
- Measured build time: 69 ms and 150 ms on ~780k synthetic rows
  (2026-12-15, 2026-12-16). Real QA and dogfood tables are far smaller.
- If the lock is not granted within 5 s, the migration fails with SQLSTATE
  `55P03`, the transaction rolls back, nothing is applied, and the run can be
  retried later (covered by test `MIG-PE-IDX-003`).
- WAL volume is about the index size (kilobytes on the current data).

## Checklist (run once per environment)

| #   | Step                | How                                                                                                                                                                                                                                                                         | PASS when                                                                   |
| --- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 1   | Preconditions       | Run from a **clean worktree at `c82af51` or later** with no further migration (never from a QA feature branch). `pnpm install --frozen-lockfile`, `pnpm build`.                                                                                                             | HEAD verified, worktree clean                                               |
| 2   | Window              | No training in progress and no sync running. Record the current ACTIVE sessions: `select count(*) from app.workout_sessions where status = 'ACTIVE'`.                                                                                                                       | count equals the known, recorded state                                      |
| 3   | Backup              | QA: the operator's QA backup procedure (`pg_dump -Fc`, roles, sha256, row counts). Dogfood: `pnpm dogfood backup`.                                                                                                                                                          | dump and checksum exist                                                     |
| 4   | Restore test        | Restore the dump into a throwaway container with no published ports and compare row counts (built into `pnpm dogfood backup`; part of the QA procedure).                                                                                                                    | restore check OK, counts equal                                              |
| 5   | Rehearsal on a copy | Restore the step-3 dump into a disposable database and run `pnpm db:migrate` against it. Take a data fingerprint before and after (md5 over sessions, performed exercises, performed sets, receipts, planned workouts, occurrence claims, auth identities).                 | fingerprint identical; migration count +1                                   |
| 6   | History before      | `select count(*), max(created_at) from drizzle.__drizzle_migrations`                                                                                                                                                                                                        | 23 rows; last = 0022 (`when` 1792440521800)                                 |
| 7   | Locks before        | `select l.mode, a.state from pg_locks l join pg_class c on c.oid = l.relation join pg_stat_activity a on a.pid = l.pid where c.relname = 'performed_exercises'`                                                                                                             | no write locks held (otherwise wait)                                        |
| 8   | Migrate             | QA: `NODE_ENV=local MIGRATION_DATABASE_URL=<QA migrator role> pnpm db:migrate`. Dogfood: `pnpm dogfood bootstrap` (the only allowed path; it takes its own `pre-migration` backup and restore check first). Record the LSN before and after: `select pg_current_wal_lsn()`. | "Migrations applied successfully"; on `55P03` nothing changed → retry later |
| 9   | History after       | as step 6                                                                                                                                                                                                                                                                   | 24 rows; newest `created_at` = 1797453797613                                |
| 10  | Index               | `select i.indexdef, x.indisvalid, x.indisready from pg_indexes i join pg_class c on c.relname = i.indexname join pg_index x on x.indexrelid = c.oid where i.indexname = 'performed_exercises_workout_session_id_idx'`                                                       | btree on `workout_session_id`, valid and ready                              |
| 11  | Data integrity      | Fingerprint from step 5 on the live database before and after; row counts; the protected QA fixtures and the dogfood history have their recorded counts.                                                                                                                    | unchanged                                                                   |
| 12  | Operational impact  | Migration duration (log), `pg_stat_activity` without waiting queries, `pg_relation_size('app.performed_exercises_workout_session_id_idx')`, WAL delta from step 8 (`pg_wal_lsn_diff`).                                                                                      | under 1 s, no waiting writes, WAL ≈ index size                              |
| 13  | Functional check    | API `/health`; one Progress detail request.                                                                                                                                                                                                                                 | 200, no errors in the log                                                   |

## Rollback

- The index is safe to keep even if application code is rolled back: older
  API code ignores it.
- To remove it: drop the index from the Drizzle schema, generate a new
  migration (`DROP INDEX`), review it, and roll it out with this same
  checklist. **Never edit `drizzle.__drizzle_migrations` by hand.**
- Emergency only, with owner approval:
  `DROP INDEX app.performed_exercises_workout_session_id_idx;`, followed by
  the corrective migration above.
- Restoring the step-3 backup is only for data damage, never for the index
  itself.

## Result record

| Environment | Date       | Operator                       | Steps 1–13 | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------- | ---------- | ------------------------------ | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| QA          | 2026-12-18 | Claude Code (owner-authorized) | PASS       | Run from a clean worktree at `3502246`, no later migration. Backup + restore check OK; rehearsal on a restored copy 23 → 24 with every app table unchanged. Live: applied, history 24 rows (newest = 0023), index valid and ready, no waiting queries, well under 1 s, WAL ≈ index size. Data fingerprint of every app table identical before, after and after the smoke check; protected QA fixtures unchanged. Read-only smoke: health live/ready 200, Progress overview/history/detail and Plan 200, no error logs. |
| Dogfood     | 2026-12-18 | Claude Code (owner-authorized) | PASS       | Same code. Manual backup + restore check OK; rehearsal on a restored copy 23 → 24, data unchanged. Live via `pnpm dogfood bootstrap` (its own pre-migration backup + restore check, then migrate): history 24 rows, index valid, no waiting queries, WAL ≈ index size. Every app table identical before/after. Smoke: health live/ready 200, unauthenticated Progress 401, no error logs.                                                                                                                              |

Detailed operator evidence (backups, fingerprints, logs) is kept outside
this public repository.
