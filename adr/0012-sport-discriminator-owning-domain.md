# ADR-0012: Sport discriminator (`owningDomain`), sport-aware snapshots and worker routing

- **Status**: **ACCEPTED 2026-12-17** — rules R1–R7 with clarifications
  C1–C4 (see "Acceptance record" at the end), owner approval recorded in
  `docs/product/VOSTIVO_V2_M0_DECISION_SUMMARY.md` §10. **Accepted is not
  implemented:** nothing in this ADR is implemented yet and no domain
  migration has been written or run. The only shipped prerequisite is the
  separate M1-PRE index (R6, PR #11, merge `c82af51`).
- **Status history**: DRAFT 2026-12-11 → direction approved by the owner
  2026-12-15 (text not accepted, summary §8) → ACCEPTED 2026-12-17.
- **Date**: 2026-12-11
- **Relates to**:
  - Multisport contract MS-3, MS-5, MS-6 and MS-9
    (`docs/product/VOSTIVO_MULTISPORT_PRODUCT_CONTRACT.md`).
  - V2 product model decisions D and G
    (`docs/product/VOSTIVO_V2_PRODUCT_MODEL.md`).
  - ADR-0011 D2, D5, D10 and D12 (text not yet published in this
    repository). This ADR adopts ADR-0011's
    owning-domain shape so the two cannot diverge. ADR-0011 is **partially
    accepted** (2026-12-17: Shared Core boundaries D1–D6 and D12 only). D10
    (FF sync commands) is **not** accepted and is cited for context only:
    this ADR adds no command types (§6) and does not depend on D10.
  - ADR-0007 (sync protocol), ADR-0008 (plan hierarchy).

## Context

These facts were verified against `origin/main` `df94dcb`:

- **No sport identity exists.** There is no sport, discipline or domain
  field in `packages/database/src/schema`, `packages/domain` or
  `packages/contracts`.
- **The session snapshot is untyped JSON assumed to be Strength.**
  - `app.workout_sessions.prescription_snapshot` is `jsonb`
    (`packages/database/src/schema/workout.ts:32`).
  - It is read through **6 production `as WorkoutPrescriptionV1` casts** in
    4 files (corrected by C1, 2026-12-17; the earlier count of 7 included a
    code comment in `prescription-compat.ts`):
    - `apps/api/src/progress/progress-read.service.ts`
    - `apps/api/src/workout/workout-command-mapping.ts`
    - `packages/progression-application/src/progression-evaluation.service.ts`
    - `apps/mobile/src/workout/prescription-compat.ts`
- **Every FINISH enqueues Strength progression unconditionally.**
  `processWorkoutCommand` enqueues `progression-evaluate-session-v1` with
  no domain check (`apps/api/src/workout/workout-command-processing.ts:180`).
- **10 server modules read `workout_sessions` assuming Strength.** This is
  the reader inventory:
  - `progress-read.service.ts`
  - `plan-read.service.ts`
  - `effective-equipment-adaptation.ts`
  - `completed-today.ts`
  - `workout-command-processing.ts`
  - `apps/worker/src/progression-evaluate-session.job.ts`
  - `planned-occurrence-authority.ts`
  - `progression-queue.ts`
  - `progression-evaluation.service.ts`
  - `workout-history.service.ts`
- **Mobile has its own copy.** It keeps `local_workout_sessions`
  (`apps/mobile/src/local-database/schema.ts:20`) and an atomic local
  migration runner (`migrations.ts`). The D-MIG-1 fix `2d5bbf2` is on
  `main`.
- **The sync prerequisites are met.** Per-command REJECTED without blocking
  the whole batch is fixed by D-SYNC-1 (`9df1ad2`, on `main`).
- **Contract rule MS-6 is not yet violated, but there is no guard.**
  Strength is the only domain today, so nothing is broken. The violation
  would happen the moment any second sport could finish a session.

## Decision (draft)

### 1. Vocabulary

- `TrainingDomain` lives in `packages/domain` (shared Core vocabulary).
- In M1 its value set is exactly **`STRENGTH`**.
  - `FUNCTIONAL_FITNESS` is added only when ADR-0011 is accepted.
  - `RUNNING` and `COMBAT` are reserved names and are not added.
- Product language says "sport"; data language says "domain". The mapping
  is 1:1.

### 2. Columns (additive)

| Table                           | Column                                                      | Rule                                                                                 |
| ------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `app.workout_sessions`          | `owning_domain training_domain NOT NULL DEFAULT 'STRENGTH'` | Authoritative per session. Immutable after insert.                                   |
| `app.programs`                  | `owning_domain training_domain NOT NULL DEFAULT 'STRENGTH'` | Owns its versions, blocks, cycles and planned workouts (no duplicated column below). |
| mobile `local_workout_sessions` | `owning_domain TEXT NOT NULL DEFAULT 'STRENGTH'`            | Added by a new atomic local migration.                                               |

- Existing rows get `STRENGTH` purely from the column default. There is no
  inference from snapshot shape and no backfill rewrite.
- On PostgreSQL ≥ 11, adding a column with a constant default is
  metadata-only, so the table is not rewritten.
- Results tables (`performed_*`, `progression_*`) stay Strength-owned by
  definition. They get no column. They are reachable only through a
  STRENGTH session (see 5).

### 3. Immutability

- A `BEFORE UPDATE` trigger on `workout_sessions` raises an exception if
  `owning_domain` changes. The application also never writes the column
  after START.
- There is a test for both layers.

### 4. Sport-aware snapshots

- The stored snapshot JSON is **not rewritten**.
- Each domain gets its own typed reader. `readStrengthPrescription(session)`:
  - asserts `owning_domain = 'STRENGTH'`;
  - validates the payload with the existing envelope checks;
  - returns `WorkoutPrescriptionV1` or a typed failure. It never throws a
    raw cast error.
- This reader **replaces all 6 production casts** (C1). Mobile gets the same
  reader in `prescription-compat.ts`.
- The reader keeps every historical snapshot that is accepted today, does
  not change existing API behaviour, and turns invalid data into a typed
  result instead of a cast error (C4). Until the `owning_domain` column
  exists (a later M1 slice), the reader cannot assert the domain; it then
  reads the payload only.
- A future domain registers its own reader. Core code never reads a
  snapshot without a domain.

### 5. Worker and read-model routing

1. `processWorkoutCommand` enqueues Strength progression **only** for
   `owning_domain = 'STRENGTH'`.
2. Defense in depth: `ProgressionEvaluationService` returns a final,
   non-retried skip outcome `NOT_STRENGTH_DOMAIN` for any other domain.
3. Each of the 10 inventoried readers either filters
   `owning_domain = 'STRENGTH'` or asserts it. Each gets a test.
4. `COMPLETE_SET_V1` and `REOPEN_SET_V1` are rejected per command with the
   stable reason `SESSION_DOMAIN_MISMATCH` if the target session is not
   STRENGTH.

### 6. Sync backward compatibility

- `START_WORKOUT_SESSION_V1` gains an **optional** `owningDomain`.
  - Absent means `STRENGTH`, so existing clients and queued outbox commands
    are unchanged.
  - Any value other than an enabled domain gets a per-command REJECTED with
    reason `DOMAIN_NOT_ENABLED`. It never fails the batch.
- No new `workout_command_type` enum values are added in this ADR. Those
  are irreversible and belong to a vertical's ADR.
- Receipts, idempotency and `sessionSeq`/`finishSeq` are unchanged.

### 7. Migration and rollout (ADR-0011 D12: ADD → ADAPT → SWITCH → CLEANUP)

1. **ADD**: one forward-only server migration. It creates the enum type
   with `STRENGTH`, adds the two columns with their defaults, and adds the
   trigger. There is no down-migration of data.
2. **ADAPT**: deploy server code that writes, reads and routes by domain.
   It still accepts old clients.
3. **SWITCH**: release mobile with the local migration. (PROPOSED R4: in
   M1 the client does not send `owningDomain`; sending starts with the
   second domain.)
4. **CLEANUP**: none planned. The default stays, because legacy rows rely
   on it.
5. **Rollback**: revert the code. The columns and defaults stay and are
   harmless. Removing them would be a destructive change and is not
   allowed.

### 8. Verification (required for acceptance of the implementation)

- **Full CI** (lint, typecheck, boundaries, unit, 3 integration suites) is
  green.
- **Migration** applies cleanly both from zero and on a **copy** of the QA
  DB.
- **Data fingerprint**: an md5 over sessions, performed sets, receipts,
  planned workouts and progression decisions is identical before and after
  the migration on that copy.
- **Isolation tests:**
  - a synthetic non-STRENGTH session (test-only enum value, in a test
    schema) never enqueues and never produces a decision;
  - immutability;
  - `SESSION_DOMAIN_MISMATCH`;
  - `DOMAIN_NOT_ENABLED`;
  - a legacy START without `owningDomain`.
- **Mobile**: the local migration crash-recovery test (existing harness)
  passes.
- **Hardware**: the owner runs a full Strength workout on the Huawei
  P20 Pro, offline then online. The result is reported separately as
  DEVICE-VERIFIED.

## Non-goals

This ADR does not cover:

- FF tables or commands;
- sport enrollment or onboarding (M2);
- session phases (M3);
- any UI change;
- any enum value beyond `STRENGTH`;
- any change to Strength engine logic.

## Alternatives considered

1. **Infer the domain from snapshot shape.** Rejected. This is the "guess
   from data" that MS-6 forbids, and it is fragile under schema evolution.
2. **A separate session table per sport.** Rejected, as already decided in
   ADR-0011 OQ-6. Lifecycle, receipts and occurrence claims are shared
   Core.
3. **A column on `planned_workouts` only.** Rejected. It cannot cover
   unplanned sessions, and it makes the session's identity depend on a
   mutable plan.
4. **A free-text domain column.** Rejected. Use an enum, so that unknown
   values fail at write time.
5. **Adding `FUNCTIONAL_FITNESS` now.** Rejected. `ALTER TYPE … ADD VALUE`
   is irreversible, and ADR-0011's Functional Fitness details are not
   accepted.

## Consequences

- Every new Core reader must state its domain. This is slightly more code,
  but it removes the silent-Strength assumption (ADR-0011 R-1).
- A second sport can be added without editing Strength engines; only
  routing tables grow.
- The DB trigger adds a tiny write cost on session updates.

## Open questions (PROPOSED)

- **OQ-12-1**: Trigger vs application-only immutability. Recommendation:
  the trigger.
- **OQ-12-2**: Does `programs.owning_domain` need to come in M1, or with
  sport enrollment in M2? Recommendation: M1. It is cheap and keeps plan
  readers honest.
- **OQ-12-3**: Should a DB-level check stop `performed_exercises` from
  attaching to a non-STRENGTH session (trigger)? Or are the application
  check plus the test enough? Recommendation: the application check plus
  the test in M1; revisit in M7.
- **OQ-12-4**: Do we enforce one ACTIVE session across domains (ADR-0011
  OQ-4) at the DB level in M1? Recommendation: no, keep the current
  per-athlete rule and decide in M2.

## Recommended resolution for acceptance (PROPOSED 2026-12-14, ACCEPTED 2026-12-17 with C1–C4)

Prepared for one owner sign-off round. Nothing here is accepted until the
owner signs `docs/product/VOSTIVO_V2_M0_DECISION_SUMMARY.md` §7.

### R1. Immutability (OQ-12-1) — DB trigger plus application rule

- `BEFORE UPDATE OF owning_domain` trigger on **both** `workout_sessions`
  and `programs`. It raises if `NEW.owning_domain IS DISTINCT FROM
OLD.owning_domain`. The trigger fires only when that column is in the
  UPDATE list, so normal session updates (finish, `finish_seq`) pay
  nothing extra.
- The application never writes the column after insert. Tests cover both
  layers.
- Alternative: application-only. Rejected. Any future code path or manual
  SQL could re-label history, which MS-18 forbids.

### R2. `programs.owning_domain` in M1 (OQ-12-2) — yes

- The cost is one metadata-only column.
- Plan, Today, Workout Preview, progression-application overlays and
  missed-workout readers can then filter by the program's domain. FF plans
  are never read as Strength plans. This closes the risk that
  `planned_workouts` is implicitly Strength today, so Plan and Today would
  otherwise read a future FF plan as a Strength plan.
- Alternative: add it in M2 with sport enrollment. Rejected. Every plan
  reader would be touched twice.

### R3. Protecting Strength progression from other sports (OQ-12-3)

Four layers, all in M1:

1. Progression is enqueued only for `STRENGTH` sessions.
2. `ProgressionEvaluationService` returns the final skip outcome
   `NOT_STRENGTH_DOMAIN`.
3. `COMPLETE_SET_V1` and `REOPEN_SET_V1` get a `SESSION_DOMAIN_MISMATCH`
   rejection.
4. Plan, overlay and progression-application readers filter
   `programs.owning_domain = 'STRENGTH'`.

A DB trigger on `performed_exercises` is **not** added in M1:

- The enum then contains only `STRENGTH`, so such a check could never fire.
- It belongs with the first second-domain enum value (ADR-0011 / M7).

The isolation test uses a test-only enum value in a test schema.

### R4. Old-client compatibility

| Case                                                                         | Behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Installed app without the field sends START                                  | `owningDomain` is absent, so the session is `STRENGTH`, unchanged.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Commands already queued in a phone outbox (incl. QA19, never replayed by us) | Unchanged wire format. Receipts and idempotency are unchanged.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| New app, old server                                                          | **Verified risk:** `WorkoutCommandDto` is validated as a nested DTO under the global `ValidationPipe` with `forbidNonWhitelisted: true` (`apps/api/src/main.ts:43-44`). An unknown `owningDomain` property on a server without ADAPT would reject the **whole batch** with 400 and stall the phone's sync. **Recommendation: in M1 the mobile client does not send `owningDomain` at all.** It only stores the local column as `STRENGTH`. Absent means STRENGTH on the server. Sending the field starts with the first second domain (M7), long after every server runs ADAPT. |
| Server code rolled back after ADD                                            | Columns with default and trigger stay. Old code never writes `owning_domain`, so nothing breaks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

### R5. Migration safety and rollback

- Drizzle (`packages/database/src/migrate.ts` → `drizzle-orm` 0.45.2
  `PgDialect.migrate`) runs **all pending migrations in one transaction**.
  Locks taken by any statement are held until the whole batch commits, and
  `CREATE INDEX CONCURRENTLY` is impossible.
- The M1 migration starts with `SET LOCAL lock_timeout = '5s'`.
  - A busy table makes the migration fail and roll back cleanly instead of
    queuing every request behind an `ACCESS EXCLUSIVE` lock.
  - `ADD COLUMN … DEFAULT` and `CREATE TRIGGER` need that lock only
    briefly. Both are metadata-only on PostgreSQL 17.
- Forward-only. **Rollback = code revert.** Columns, enum and trigger stay
  and are harmless. Dropping them is destructive and is not part of any
  rollback.
- Before any shared environment, the migration is run on a **copy**:
  - the QA DB copy, with the data fingerprint identical before and after;
  - a fresh DB from zero.

  The live QA DB and dogfood are migrated only with separate owner
  approval.

### R6. Performance index `performed_exercises(workout_session_id)` — separate rollout (owner requirement 2026-12-15)

**The owner requires a separate rollout.** The index ships as its **own
change (own PR, own migration, own deployment)**, before and independent of
the domain migration. It is never in the same Drizzle batch as the domain
migration.

Reasons:

- **Different purpose and rollback.** The index can be dropped safely, the
  domain columns cannot. Separate changes keep reviews and reverts
  independent.
- **Locking.** A plain `CREATE INDEX` holds a `SHARE` lock: it blocks
  writes to `performed_exercises`, but not reads, for the build time.
  - Measured: 69 ms (2026-12-15) and 150 ms (2026-12-16, PR #11) for
    780 k rows on the synthetic benchmark (tmpfs).
  - At today's data size (QA and dogfood are tiny) this is milliseconds.
- **Drizzle runs all pending migrations in one transaction.** Shipping the
  index alone means its lock is released at its own commit and cannot stack
  with the domain migration's `ACCESS EXCLUSIVE` locks. The migration starts
  with `SET LOCAL lock_timeout = '5s'`. Bigger production tables later need
  a non-transactional `CREATE INDEX CONCURRENTLY` path (separate decision).
- **No dependency on open M0 items.** It changes no product behaviour. It is
  still a schema change, so implementation, any migration of a shared
  environment and deployment each need explicit approval.
- Verification: the migration test from zero, the measured query plans
  (Index Scan instead of Seq Scan) on a **copy** of the QA DB, and the data
  fingerprint unchanged.

### R7. One ACTIVE session across domains in the DB (OQ-12-4) — no DB constraint in M1

- In M1 only `STRENGTH` exists, so the rule "one ACTIVE session across
  sports" (M0-OPEN-3, PROPOSED) adds nothing beyond today's behaviour.
- A partial unique index `(user_id) WHERE status = 'ACTIVE'` would
  **conflict with Planned Workout Occurrence Authority V1**. That rule
  legitimately accepts a SECONDARY session started on another device or
  offline, which may be ACTIVE at the same time.
- Decide the enforcement point in M2 together with multi-sport Today.
- **Owner requirement (2026-12-15): conflicts between active workouts on
  different devices must never be resolved by discarding saved sets.** Any
  future enforcement (M2) keeps every accepted `COMPLETE_SET_V1` and its
  receipt; a losing session is resolved by state (for example SECONDARY or
  a user choice in UI), never by deleting performed data. A test must prove
  zero lost sets in the two-device offline scenario.

## Acceptance record (2026-12-17)

The owner accepted R1–R7 with the following clarifications. They are part
of this ADR and take precedence over any earlier wording above.

- **C1 — Cast inventory.** There are **6** production
  `as WorkoutPrescriptionV1` casts: `apps/api/src/workout/workout-command-mapping.ts`
  (1, START write boundary), `apps/api/src/progress/progress-read.service.ts`
  (2), `packages/progression-application/src/progression-evaluation.service.ts`
  (2), `apps/mobile/src/workout/prescription-compat.ts` (1).
- **C2 — Cross-device proof.** In M1 the existing integration test
  `OCC-DATA` (`apps/api/src/workout/occurrence-authority.integration.test.ts`,
  "both devices' different sets survive under their own sessions") is the
  required proof for R7 and must stay green. A real two-device offline
  conflict test is added in M2, together with any enforcement of one ACTIVE
  session.
- **C3 — Migration base.** Every M1 migration is generated from a `main`
  that already contains 0023 (merge `c82af51`). Drizzle applies only
  migrations whose journal `when` is newer than the last applied one, so a
  migration generated on an older base could be skipped silently. No M1
  migration enters a release before 0023 has been rolled out and verified
  on its own (checklist:
  [`docs/engineering/MIGRATION-0023-ROLLOUT.md`](../docs/engineering/MIGRATION-0023-ROLLOUT.md)).
- **C4 — Reader behaviour.** The typed reader accepts every historical
  snapshot that is accepted today, does not change existing API behaviour,
  and handles invalid data with a typed result (per-call-site behaviour:
  [`docs/engineering/M1-SLICE-1-HANDOFF.md`](../docs/engineering/M1-SLICE-1-HANDOFF.md) §3).
