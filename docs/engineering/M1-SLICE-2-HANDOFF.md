# M1 Slice 2 handoff — `owning_domain` (short)

- **Status**: IMPLEMENTED, TESTED (PC) — 2026-12-19. Migration **0024**
  (`0024_owning_domain.sql`) is merged code only: it has **not** been applied
  to the live QA or dogfood database (that needs its own owner approval and
  the checklist below). Not TESTED (HW). The C3 gate was met first:
  [migration 0023](./MIGRATION-0023-ROLLOUT.md) was rolled out and verified on
  QA and dogfood on 2026-12-18, and 0024 was generated from a `main` that
  contains 0023.
- **Source**: [ADR-0012](../../adr/0012-sport-discriminator-owning-domain.md)
  R1–R7, C1–C4; M1 contract in [`M1-SLICE-1-HANDOFF.md`](./M1-SLICE-1-HANDOFF.md) §1.
- **Builds on Slice 1**: `TrainingDomain` (`STRENGTH` only) and the typed
  `readStrengthPrescription` reader.

| Area                 | Slice 2 scope                                                                                                                                                                                                                                                                                         |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schema (additive)    | One Drizzle migration: enum `training_domain ('STRENGTH')`; `workout_sessions.owning_domain` and `programs.owning_domain` `NOT NULL DEFAULT 'STRENGTH'` (metadata-only on PG 17, no table rewrite); `SET LOCAL lock_timeout = '5s'`. No backfill statement needed, no data change, no down-migration. |
| Immutability (R1)    | `BEFORE UPDATE OF owning_domain` trigger on both tables raising on any change; the application never writes the column after insert. Tests: DB trigger and application layer.                                                                                                                         |
| Worker routing (R3)  | Enqueue `progression-evaluate-session-v1` only for `STRENGTH` sessions (`apps/api/src/workout/workout-command-processing.ts`, the `enqueueProgressionEvaluateSession` call). `ProgressionEvaluationService` also refuses a foreign domain with a final skip `NOT_STRENGTH_DOMAIN` (defense in depth). |
| Read-model filtering | Every Strength reader of `workout_sessions` / `programs` (Progress, Plan/Today/Workout Preview, progression evidence, missed-workout, occurrence authority) filters or asserts `owning_domain = 'STRENGTH'`. Inventory the readers first; each gets a test with a non-Strength row in a test schema.  |
| Old clients (R4)     | START without `owningDomain` = STRENGTH. **The M1 mobile client does not send the field** (`forbidNonWhitelisted` on an older server would reject the whole batch). Server accepts the optional field; per-command `DOMAIN_NOT_ENABLED` / `SESSION_DOMAIN_MISMATCH` rejections, never batch-level.    |
| Mobile local DB      | Local migration `local_workout_sessions.owning_domain` default `STRENGTH`, through the hand-rolled runner with crash-recovery tests. Not sent on the wire in M1.                                                                                                                                      |
| Proof                | Full CI; migration from zero and on a **copy** of the QA backup with an md5 fingerprint before/after; old-client replay; `OCC-DATA` green (C2); live QA/dogfood migrated only with separate owner approval and the same checklist style as 0023.                                                      |
| Out of scope         | Any second enum value, UI, onboarding, sport selection, `experienceMode` rename (M2), one-ACTIVE-session enforcement (M2).                                                                                                                                                                            |

## Implementation (2026-12-19)

- **Schema**: `packages/database/src/schema/training-domain.ts`
  (`TRAINING_DOMAIN_VALUES = ["STRENGTH"]`, equal to the domain's
  `TRAINING_DOMAINS` by test), migration `0024_owning_domain.sql`: enum, two
  `NOT NULL DEFAULT 'STRENGTH'` columns, function
  `app.forbid_owning_domain_change()` and the two `BEFORE UPDATE OF
owning_domain` triggers (SQLSTATE `23000`). Journal `when` is newer than
  0023's. No backfill, no table rewrite (relfilenode unchanged in test).
- **Write path**: START inserts `owningDomain ?? STRENGTH`; a duplicate START
  never relabels a session (REJECTED). COMPLETE/REOPEN into a non-Strength
  session → same-owner `REJECTED` + `SESSION_DOMAIN_MISMATCH` (receipt kept,
  nothing written). START with a disabled/unknown `owningDomain` →
  stateless `REJECTED` + `DOMAIN_NOT_ENABLED` before mapping (no receipt,
  no session), the rest of the batch continues. The DTO accepts any string
  ≤ 64 chars, so an unknown domain is never a batch 400. Planned provenance
  must come from a program of the session's domain. No production code
  updates `owning_domain` (static guard test).
- **Progression**: enqueue only on a Strength FINISH / late Strength set;
  the worker re-reads the session domain and returns
  `notStrengthDomain` (final, no retry); `ProgressionEvaluationService`
  returns `NOT_STRENGTH_DOMAIN` and excludes non-Strength prior evidence.
  Strength decisions and rules are unchanged.
- **Reader inventory (all filtered to `STRENGTH`)**: active-program
  resolution (Today, Plan, missed-workout preview/apply, effective schedule —
  a foreign ACTIVE program is ignored, never `ACTIVE_PROGRAM_AMBIGUOUS`),
  Workout Preview ownership, Available-Time preview source, equipment
  adaptation target, completed-today, Progress (overview, history, detail,
  exercise history, next exposure), substitute-load history, workout
  history, progression prior evidence, occurrence authority, progression
  plan context (`resolvePlanContext`). Progression apply/display-name read
  applications that only exist on Strength slots (transitive).
- **Mobile**: local migration `0013_local_workout_sessions_owning_domain`
  (default `STRENGTH`, crash-recovery tests updated). The M1 client sends no
  `owningDomain` (test on the real outbox payload).

## Test evidence — TESTED (PC)

| Proof                                                                                                                                            | Where                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Migration from 0023 with history, no rewrite, defaults, enum, NOT NULL, immutability on both tables, `lock_timeout` `55P03` with nothing applied | `apps/api/src/workout/owning-domain-migration.integration.test.ts` (MIG-OD-001..004)                                                                                                                                                                   |
| Foreign session/program never written into, enqueued, evaluated or read                                                                          | `owning-domain-isolation.integration.test.ts` (M1S2-ISO-001..008)                                                                                                                                                                                      |
| Old-client outbox, per-command rejection, duplicate/late/stale/post-FINISH                                                                       | `owning-domain-sync.integration.test.ts` (M1S2-SYNC-001..004)                                                                                                                                                                                          |
| Wire compatibility through the real ValidationPipe                                                                                               | `owning-domain-wire.test.ts` (M1S2-WIRE-001..003)                                                                                                                                                                                                      |
| Enum parity, mapping, no application write                                                                                                       | `owning-domain.m1s2.test.ts` (M1S2-UNIT-001..006)                                                                                                                                                                                                      |
| Worker domain routing                                                                                                                            | `apps/worker/src/progression-evaluate-session.owning-domain.integration.test.ts`                                                                                                                                                                       |
| Mobile outbox without `owningDomain`                                                                                                             | `apps/mobile/src/workout/owning-domain.m1s2.test.ts`                                                                                                                                                                                                   |
| QA-backup copy                                                                                                                                   | Restored into a throwaway database, brought to the live state (0023), then 0024 applied: every app table identical with the new column excluded; only the column and one history row added; all rows `STRENGTH`. Evidence kept outside the repository. |

**Test seam and limitation.** The production enum has only `STRENGTH`, so a
second domain cannot exist in any real database. Isolation tests run in
their own scratch database, add a test-only label
(`TEST_ONLY_FOREIGN_DOMAIN`) there and insert foreign rows directly; the
label is never in a migration or in the production enum. Consequently a
real non-Strength START end-to-end (a client creating such a session) is
not testable in M1: it is covered by the boundary test that every
non-`STRENGTH` `owningDomain` is refused per command.

## 0024 live rollout (not performed)

Same checklist style as [0023](./MIGRATION-0023-ROLLOUT.md), QA first then
dogfood, each with its own owner approval: clean worktree at the merge
commit; window with no sync; backup + restore check; rehearsal on a copy
with the fingerprint excluding `owning_domain`; history 24 → 25; both
triggers present; columns `NOT NULL DEFAULT 'STRENGTH'`; every row
`STRENGTH`; fingerprint unchanged; smoke (health, Progress, Plan, an old
client START). Rollback = code revert (forward-only, ADR-0012 R5); the
columns are harmless to older code.
