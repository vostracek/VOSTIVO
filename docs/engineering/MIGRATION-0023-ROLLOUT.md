# Migration 0023 — separate rollout checklist

- **Status**: PREPARED, NOT PERFORMED. Every environment needs its own
  explicit owner approval. Merging PR #11 (`c82af51`) is **not** approval
  to migrate any database.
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

| Environment | Date | Operator | Steps 1–13 | Notes |
| ----------- | ---- | -------- | ---------- | ----- |
| QA          | —    | —        | NOT RUN    |       |
| Dogfood     | —    | —        | NOT RUN    |       |
