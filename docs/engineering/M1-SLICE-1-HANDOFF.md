# M1 implementation contract and Slice 1 handoff

- **Status**: Slice 1 IMPLEMENTED and TESTED (PC) on branch
  `m1/strength-prescription-reader` (2026-12-18); not TESTED (HW). The rest
  of M1 (§1) is not implemented. Slice 2: [`M1-SLICE-2-HANDOFF.md`](./M1-SLICE-2-HANDOFF.md).
- **Source**: [ADR-0012](../../adr/0012-sport-discriminator-owning-domain.md)
  (ACCEPTED 2026-12-17, R1–R7 with C1–C4) and the M0 decision summary
  ([`VOSTIVO_V2_M0_DECISION_SUMMARY.md`](../product/VOSTIVO_V2_M0_DECISION_SUMMARY.md)
  §10).
- **Status vocabulary**: `DESIGNED / IMPLEMENTED / TESTED (PC) / TESTED (HW) /
BLOCKED / FUTURE`.

## 1. M1 contract (whole milestone)

**Goal**: the sport discriminator from ADR-0012, with no visible change and
no change to Strength behaviour.

| Area         | Contract                                                                                                                                                                                                                                                                                                                                                                                |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope        | `TrainingDomain = STRENGTH` in `packages/domain`. Additive server migration: enum `training_domain`, `workout_sessions.owning_domain` and `programs.owning_domain` `NOT NULL DEFAULT 'STRENGTH'`, trigger forbidding a change of `owning_domain`. Local mobile migration `local_workout_sessions.owning_domain`.                                                                        |
| Code         | `readStrengthPrescription()` replaces the **6** production casts (C1). Progression is enqueued only for STRENGTH; `ProgressionEvaluationService` skips with `NOT_STRENGTH_DOMAIN`. Session readers get a domain filter or assert. START accepts an optional `owningDomain` (the M1 mobile client does not send it, R4). Per-command `DOMAIN_NOT_ENABLED` and `SESSION_DOMAIN_MISMATCH`. |
| Out of scope | Any other enum value, UI, onboarding, session phases, Strength engine changes, new sync command types, renaming `experienceMode` (stays until M2).                                                                                                                                                                                                                                      |
| Invariants   | Historical data unchanged; an old client without `owningDomain` keeps working; no table rewrite; no data down-migration.                                                                                                                                                                                                                                                                |
| Tests        | Full CI (lint, typecheck, boundaries, unit, the three integration suites); migration from zero; migration on a **copy** of the QA database with an md5 fingerprint before and after; trigger; isolation (a test-only domain never enqueues or produces a decision); replay of old-client commands; local migration with crash recovery; `OCC-DATA` stays green (C2).                    |
| Hardware     | The owner runs a full Strength workout offline and online on the test phone; reported separately as `TESTED (HW)`.                                                                                                                                                                                                                                                                      |
| Data safety  | New worktree from `origin/main`. The live QA and dogfood databases are not migrated without explicit owner approval. Protected QA sessions and plans stay untouched; nothing is deleted.                                                                                                                                                                                                |
| Migrations   | Generated only from a `main` that contains 0023 (C3). The `owning_domain` migration ships only after [migration 0023 has been rolled out and verified](./MIGRATION-0023-ROLLOUT.md).                                                                                                                                                                                                    |
| Rollback     | Revert the code; the columns and defaults stay (harmless).                                                                                                                                                                                                                                                                                                                              |
| Done when    | CI green, fingerprint identical, all tests above, hardware PASS, PR reviewed by the owner.                                                                                                                                                                                                                                                                                              |

M1 is delivered in slices. **Slice 1** below needs no migration and does not
depend on the 0023 rollout.

## 2. Slice 1 — `TrainingDomain` and the typed `readStrengthPrescription`

**Start point**: a new worktree from `origin/main` (`c82af51` or later),
for example branch `m1/strength-prescription-reader`. One logical commit,
one Draft PR, merge only with owner approval.

**Scope**

1. `packages/domain`: `TRAINING_DOMAINS = ["STRENGTH"] as const` and
   `type TrainingDomain`. Vocabulary only; it is not stored or sent yet.
2. A shared pure function
   `readStrengthPrescription(value: unknown): Result<WorkoutPrescriptionV1, StrengthPrescriptionReadError>`
   in the package that owns `WorkoutPrescriptionV1`, with no infrastructure
   dependency (`pnpm boundaries:check` reports 0 violations).
   - **As implemented (C4 takes precedence over the first draft of this
     handoff):** it checks only the structural envelope whose dereference
     already throws today: the document is an object, `exercises` is an
     array of objects, and every `sets` is an array of objects. Leaf fields
     (`prescriptionId`, `name`, `prescriptionExerciseId`, …) are not
     checked, because today's readers tolerate their absence and the START
     boundary already validates them (`isPrescriptionShapeValid`); checking
     them could reject snapshots that read fine today.
   - **As implemented:** the reader never copies or normalizes; it returns
     the same object. The `setType` default stays only in the mobile
     `normalizeStoredPrescription` (now layered on the reader), because the
     server's Progress counts sets by `setType` and a server-side default
     would change API output for legacy snapshots.
   - Unknown fields are kept; the snapshot is never rewritten.
   - Errors are typed (`kind`: `NOT_AN_OBJECT`, `MISSING_FIELD`,
     `INVALID_FIELD`, plus a path) and never echo snapshot content.
3. Replace all 6 production casts (C1), with the behaviour in §3.

**Out of scope**: the `owning_domain` column, triggers, worker routing,
`SESSION_DOMAIN_MISMATCH`, `DOMAIN_NOT_ENABLED`, renaming `experienceMode`,
any UI change, any migration (server or local SQLite), any wire change.

## 3. Behaviour per call site (ADR-0012 C4)

| Call site                                                                                     | Today                                                  | After Slice 1                                                                                                                                                             |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/workout/workout-command-mapping.ts:32` (START, write)                           | `dto.prescription as unknown as WorkoutPrescriptionV1` | Reader. **Must accept everything the server accepts today.** If parity finds a single accepted input that the reader rejects: STOP and report; do not change behaviour.   |
| `apps/api/src/progress/progress-read.service.ts:230` (exercise history)                       | cast                                                   | Reader. An unreadable snapshot returns the same HTTP outcome as today; structured log without snapshot content.                                                           |
| `apps/api/src/progress/progress-read.service.ts:422` (workout detail)                         | cast                                                   | Same as above.                                                                                                                                                            |
| `packages/progression-application/src/progression-evaluation.service.ts:163` (anchor)         | cast                                                   | Reader. An unreadable anchor snapshot throws a typed error (today's semantics: the job fails and pg-boss retries); no new evaluation outcome.                             |
| `packages/progression-application/src/progression-evaluation.service.ts:300` (prior evidence) | cast                                                   | Reader. An unreadable snapshot is excluded (`continue`), exactly like today's `context === null`: excluded, never fabricated.                                             |
| `apps/mobile/src/workout/prescription-compat.ts:27`                                           | cast inside `normalizeStoredPrescription`              | `normalizeStoredPrescription` delegates to the shared reader; on error it throws a typed error at the same place as today. The logger behaves identically for valid data. |

## 4. Tests

- **Unit (reader)**: a valid snapshot; a historical snapshot without
  `setType` (default applied); missing or invalid `prescriptionId`,
  `exercises`, `prescriptionExerciseId`, `sets`; `null`, an array, a number,
  a string; unknown fields kept; for valid data the result deep-equals
  today's `normalizeStoredPrescription` result.
- **Parity**: every snapshot from a restored copy of the latest verified QA
  backup, plus synthetic snapshots, passes the reader and equals today's
  cast (plus the `setType` default). Every START DTO in the existing test
  fixtures passes.
- **Integration (API, progression-application, worker)**: existing counts
  unchanged apart from new tests; a new test for an unreadable snapshot in
  Progress detail (same status as today) and in prior evidence (excluded).
- **Mobile SQLite regression**: the existing repository tests on real
  SQLite and the `prescription-compat` tests pass; new test: an active
  session with an old snapshot without `setType` → `completeSet()` works.
- **Guard**: a test or lint rule that production code contains no
  `as WorkoutPrescriptionV1`.

## 5. Acceptance criteria

1. Zero production `as WorkoutPrescriptionV1`; zero changes in
   `packages/database/drizzle` and `apps/mobile/src/local-database/migrations.ts`.
2. No change to `packages/contracts` wire types or to HTTP responses for
   valid data.
3. 100 % parity on the QA backup copy and the synthetic data.
4. Full CI green (lint, typecheck, boundaries 0 violations, unit, three
   integration suites).
5. One logical commit, one Draft PR; merge only with owner approval.
6. `TESTED (HW)`: a Strength workout on the test phone, offline then online,
   behaves unchanged. It is reported separately and does not gate the merge
   unless the owner decides otherwise.
