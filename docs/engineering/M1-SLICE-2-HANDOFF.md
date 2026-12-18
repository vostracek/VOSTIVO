# M1 Slice 2 handoff — `owning_domain` (short)

- **Status**: DESIGNED. Not started. **Gate:** do not generate or merge this
  migration until [migration 0023](./MIGRATION-0023-ROLLOUT.md) has been
  rolled out and verified on QA and dogfood (ADR-0012 C3). Generate it only
  from a `main` that contains 0023.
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
