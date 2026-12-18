# Vostivo V2 — Product Model, M0 Decisions and Roadmap

- **Status**: **M0 PASS** (2026-12-18; decisions complete 2026-12-17, item 20 met by the docs Draft PR): the owner decided every remaining M0 item and accepted ADR-0012 with C1–C4; record in `VOSTIVO_V2_M0_DECISION_SUMMARY.md` §10. Approved rules are not implemented; M1 has not started. Earlier: M0 **OWNER APPROVAL PARTIAL** (2026-12-15): the owner approved the product and architecture direction; per-item state in `VOSTIVO_V2_M0_DECISION_SUMMARY.md` §8. Previously READY FOR OWNER REVIEW (2026-12-14). Contract V1 is reconciled into the contract (Annex A, hash verified). **M0 is not PASS** until the owner signs off the decisions in §3 "Decisions for owner review". Not merged.
- **Strategy (APPROVED 2026-12-11)**: Variant **B**, a controlled rebuild of
  the existing application. No new project, and no rewrite of working
  infrastructure (Audit 00).
- **Binding contract**: [`VOSTIVO_MULTISPORT_PRODUCT_CONTRACT.md`](./VOSTIVO_MULTISPORT_PRODUCT_CONTRACT.md).
- **Implementation state**: [`MULTISPORT-GAP-MATRIX.md`](./MULTISPORT-GAP-MATRIX.md).
- **Technical first block**: [`adr/0012-sport-discriminator-owning-domain.md`](../../adr/0012-sport-discriminator-owning-domain.md) (ACCEPTED 2026-12-17 with C1–C4; not implemented).
- **Related**: ADR-0011 Functional Fitness on a shared Core. PARTIALLY
  ACCEPTED 2026-12-17 (Shared Core D1–D6 and D12); FF details remain
  PROPOSED. Its text is not yet published in this repository; until it is, the accepted boundaries are summarized in ADR-0012 and in `VOSTIVO_V2_M0_DECISION_SUMMARY.md` §10.

Status vocabulary for implementation claims: `DESIGNED / IMPLEMENTED / TESTED (PC) / TESTED (HW) / BLOCKED / FUTURE` (contract MS-9, V1 §5.4).

Labels used throughout: **APPROVED** (product rule decided by the owner),
**PROPOSED** (recommendation awaiting decision), **EXISTING LOCKED**
(already a locked decision on `main`).

## 1. Source-of-truth status

| Source                                                         | Status                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VOSTIVO_MULTISPORT_PRODUCT_CONTRACT_V1.md` (owner's original) | **FOUND and RECONCILED (2026-12-14).** SHA-256 `5af16217…0855` verified; embedded verbatim as Annex A of the contract. Rules that existed only in V1 became MS-14..MS-19; CONFLICT-1 (Coached) was signed off 2026-12-15 and CONFLICT-2 (status vocabulary) 2026-12-17.                                                       |
| `docs/product/VOSTIVO_MULTISPORT_PRODUCT_CONTRACT.md`          | MS-1..MS-9 restated, plus MS-10..MS-13 added by this M0 (from the owner's 2026-12-11 V2 principles).                                                                                                                                                                                                                          |
| `CLAUDE.md`                                                    | Links the contract as a mandatory check.                                                                                                                                                                                                                                                                                      |
| ADR-0011                                                       | PARTIALLY ACCEPTED 2026-12-17 (Shared Core D1–D6 and D12; FF details remain PROPOSED). Its owning-domain shape (D2, OQ-6), worker routing (D5) and additive rollout (D12) are adopted by ADR-0012, so the two stay consistent. Its blocking prerequisites D-SYNC-1 (`9df1ad2`) and D-MIG-1 (`2d5bbf2`) are **now on `main`**. |

## 2. Product model (V2)

```
User account (1) ── AuthIdentity (Supabase)               Shared Core
  └─ AthleteProfile (1)
       ├─ productMode: GUIDED | ADAPTIVE | EXPERT          (today: field `experienceMode`)
       ├─ shared constraints: availability, schedule, limitations, units, time zone
       ├─ SportEnrollment (1..n)   sport, role PRIMARY|ADDITIONAL, status ACTIVE|PAUSED
       │    ├─ trainingExperience: BEGINNER | INTERMEDIATE | ADVANCED   (per sport)
       │    └─ <Sport>TrainingProfile (versioned)  goals, equipment, baselines  ← sport vertical
       ├─ CoachingRelationship (0..n, future)       coach ↔ athlete, scoped per sport
       └─ Athlete Memory (future, Core)              facts with provenance, never sport results
Program (owningDomain)  → versions → blocks → cycles → planned workouts      ← per sport
WorkoutSession (owningDomain, immutable)  → phases: WARM_UP · MAIN · COOLDOWN
  └─ results: Strength performed_* | FF results | …  (vertical-owned tables)
Engines: per sport (strength/progression, strength/program-generation, ff/…)
```

### Principles

| #                        | Principle                                                                                                                                                | Label                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| MS-1..MS-9, MS-14..MS-19 | As in the contract (V1 reconciled)                                                                                                                       | APPROVED (V1 §-mapped)                                                                                          |
| MS-10                    | Training experience is set **per sport**; product mode is **one per athlete** and independent of experience.                                             | APPROVED (2026-12-11)                                                                                           |
| MS-11                    | **Coached** is a coach–athlete **relationship**. It is never a training-experience level and never a product mode.                                       | APPROVED. Matches the EXISTING LOCKED rule in `CLAUDE.md` that "persisted `experienceMode` excludes `COACHED`". |
| MS-12                    | No automatic cross-sport transfer into any sport's progression without explicitly approved, versioned rules.                                             | APPROVED (2026-12-11)                                                                                           |
| MS-13                    | Warm-up, main part and optional cooldown are part of the **workout lifecycle from the start** (Core session phases). They are not added later as fields. | APPROVED (2026-12-11)                                                                                           |

## 3. M0 decisions — recommendations and acceptance criteria

### A. One account, multiple sports — PROPOSED

- **Model.** `SportEnrollment` belongs to the AthleteProfile:
  - sport;
  - role: exactly **one PRIMARY**, any number ADDITIONAL;
  - status: ACTIVE or PAUSED.
- **Lifecycle.** Adding a sport never creates a user or profile. Removing a
  sport means PAUSED: history is kept and never deleted.
- **Availability.** Only sports that are released can be enrolled. Today
  that is Strength. Other sports show "coming soon" and cannot be enrolled.
- **AC:**
  1. One identity owns all enrollments.
  2. Exactly one PRIMARY, enforced by a DB constraint.
  3. Pausing keeps all history readable.
  4. An unreleased sport cannot be enrolled (server-side check).

### B. Per-sport training profile and experience — PROPOSED

- **Per sport.** `trainingExperience` sits on the SportEnrollment. A
  `<Sport>TrainingProfile` is a versioned vertical table holding goals,
  equipment, baselines and preferences.
- **Shared.** Availability, schedule, limitations, units and time zone live
  on the AthleteProfile.
- **Versioning.** A profile change creates a new profile version. A generated
  program records the profile version it came from.
- **Experience mapping.** The Strength vertical defines what each experience
  level means. For example, a BEGINNER on 2–3 days gets a full-body plan,
  never an Upper/Lower split.
- **AC:**
  1. Experience is stored per enrollment and never on the account.
  2. Changing Strength experience does not alter another sport.
  3. A profile change does not rewrite any existing plan or history.

### C. Coached as a relationship — PROPOSED (direction APPROVED, MS-11)

- **Model.** `CoachingRelationship` (coach user, athlete profile, sport
  scope, status, permissions):
  - It does **not** change the product mode.
  - The coached experience is _derived_ from an active relationship.
  - Coach-authored plans are programs with `authoredBy = COACH`.
- **Out of V2 first blocks.** Design only, together with ADR-0011 D14.
- **AC:**
  1. There is no `COACHED` value in experience or product-mode enums.
  2. Coach access is an authorization check per sport scope.
  3. Private coach notes stay structurally protected (existing principle).

### D. Sport isolation of Progress and progression engines — PROPOSED (rule APPROVED, MS-6)

- **Engines.** Progression and adaptation engines run **only** for sessions
  whose `owningDomain` matches the engine's sport:
  - The worker routes by domain.
  - Each engine also refuses a foreign domain (defense in depth).
- **Progress.** Read models are per sport. Shared views (calendar,
  consistency) count sessions but never mix sport metrics.
- **AC:**
  1. A test proves a non-Strength session never enqueues or produces a
     progression decision.
  2. Strength Progress counts only Strength sessions.
  3. Strength outputs on existing data are byte-identical before and after.

### E. Cross-sport load and recovery — PROPOSED

- **V2 default: nothing automatic.** The Core may _show_ all sports in the
  calendar and may warn about scheduling conflicts. Examples:
  - heavy legs the day before a long run;
  - two sessions on the same day.
- **Future rules.** Any cross-sport influence must be:
  - an approved, versioned, explainable rule (its own ADR);
  - applied as an **input to planning**, such as a schedule suggestion;
  - never a change to another sport's progression history or decisions.
- **AC:**
  1. No code path reads one sport's results into another sport's engine.
  2. Any warning is labelled informational and is reversible.

### F. Active sport and propagation — PROPOSED

- **Active sport.** The active sport is a UI context. It defaults to PRIMARY
  and is switchable from Today, Plan and Progress headers. It is persisted
  per device and is **not** an authorization concept.
- **Propagation.** Today, Plan, Workout Preview and Progress read the
  active sport's read models. Active Workout follows the **session's
  `owningDomain`**, not the switcher.
- **Today.** PROPOSED: Today shows the active sport, plus one compact line
  for other sports scheduled today (from the Core calendar).
- **AC:**
  1. Switching never alters data.
  2. An unknown or unreleased sport renders an explicit empty state, never
     Strength widgets.
  3. An ACTIVE session of another sport is surfaced on Today.

### G. Session ownership, versioning and history protection — PROPOSED (shape per ADR-0011 D2 and ADR-0012)

- **Ownership.** Every session has exactly one `owningDomain`, which is
  **immutable after START**. A domain-aware snapshot is read through a
  typed reader per sport. Legacy rows are STRENGTH by default, with no
  rewrite.
- **Active sessions.** PROPOSED (ADR-0011 OQ-4): at most **one ACTIVE
  session per athlete across all sports**.
- **AC:**
  1. A DB-enforced immutability test exists.
  2. Fingerprints of all existing sessions, sets, receipts and decisions are
     identical before and after migration.
  3. Legacy clients sync unchanged.

### Decisions for owner review (PROPOSED unless marked)

One table for everything that blocked M0 PASS or M1 GO. Nothing here is
APPROVED until the owner says so. The owner's decisions (2026-12-15 and
2026-12-17) are recorded in `VOSTIVO_V2_M0_DECISION_SUMMARY.md` §8 and §10;
the Recommendation column below is the proposal as it was reviewed.

**The one-round owner sign-off sheet (20 items, Czech) is
[`VOSTIVO_V2_M0_DECISION_SUMMARY.md` §7](./VOSTIVO_V2_M0_DECISION_SUMMARY.md).**
ADR-0012 resolutions R1–R7 are in the ADR itself.

| ID           | Decision                                                                                                                                                                   | Recommendation                                                                                                                                                          | Risk if wrong                                                                                               | Impact                                                        |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| CONFLICT-1   | Coached: fourth product mode (V1 §1.5) or relationship (MS-11, locked rule)                                                                                                | Relationship (`CoachingRelationship`); UI shows a **derived** "Coached" state; never a stored `ProductControlMode` value                                                | As a stored mode: mode and coaching get entangled, coach end-of-relationship would rewrite athlete settings | Contract MS-11 wording; future coach model; no M1 code impact |
| CONFLICT-2   | Status vocabulary                                                                                                                                                          | V1 six states everywhere; `DEVICE-VERIFIED` = `TESTED (HW)`                                                                                                             | Low; mixed vocabulary in reports                                                                            | Docs and reports only                                         |
| UI-NAMING    | Two "Expert" words (level and mode)                                                                                                                                        | Level: Začátečník / Pokročilý / Expert. Mode shown as "Kdo rozhoduje o změnách plánu": Vostivo rozhoduje · Vostivo navrhuje · Rozhoduji já                              | Users confuse level with control                                                                            | M2 onboarding copy                                            |
| M0-OPEN-2    | Accept ADR-0011                                                                                                                                                            | Accept D1–D6 and D12 now; FF details later                                                                                                                              | FF later needs a Core rework                                                                                | M1 design is already aligned                                  |
| M0-OPEN-3    | One ACTIVE session across all sports                                                                                                                                       | Yes (app rule; DB enforcement decided in M2, see OQ-12-4)                                                                                                               | Two parallel sessions confuse Today and sync                                                                | M2 rule                                                       |
| M0-OPEN-4    | Today with multiple sports                                                                                                                                                 | Active sport plus a compact "also today" line                                                                                                                           | Hidden sessions of other sports                                                                             | M2 UX                                                         |
| M0-OPEN-5    | Cross-sport warnings in V2                                                                                                                                                 | Scheduling-conflict warnings only (MS-12)                                                                                                                               | Unvalidated load advice                                                                                     | M2+ scope                                                     |
| M0-OPEN-6    | `experienceMode` → `productMode` rename                                                                                                                                    | Document the alias in ADR-0012; rename in M2                                                                                                                            | Naming confusion persists in code                                                                           | ADR-0012 text; M2 migration                                   |
| M0-OPEN-7    | Warm-up and cooldown mandatory?                                                                                                                                            | Warm-up recommended and skippable; cooldown optional; neither blocks Finish                                                                                             | Friction or skipped warm-ups                                                                                | M3                                                            |
| M0-OPEN-8    | Guided/Adaptive/Expert behaviour per sport                                                                                                                                 | Strength: existing (GUIDED auto-applies MINOR progression); MAJOR changes always need approval (internal methodology review); other sports specified with each vertical | Silent major changes                                                                                        | methodology, M5                                               |
| OQ-12-1      | `owning_domain` immutability: DB trigger or application only                                                                                                               | Trigger + test                                                                                                                                                          | App-only can be bypassed by a future code path                                                              | M1 migration                                                  |
| OQ-12-2      | `programs.owning_domain` already in M1                                                                                                                                     | Yes                                                                                                                                                                     | Later backfill of plans; plan readers guess the sport                                                       | M1 migration                                                  |
| OQ-12-3      | DB check that Strength results attach only to STRENGTH sessions                                                                                                            | Application check + test in M1; revisit in M7 (FF)                                                                                                                      | A bug could attach sets to a foreign session before FF exists                                               | M1 tests                                                      |
| OQ-12-4      | One ACTIVE session across domains enforced in DB in M1                                                                                                                     | No; decide in M2 together with M0-OPEN-3                                                                                                                                | Premature constraint blocks recovery flows                                                                  | none in M1                                                    |
| TARGET-USER  | `CLAUDE.md` says the V1 Strength target user is intermediate-to-advanced; V2 includes Beginner (MS-19, M5)                                                                 | Keep V2 three levels; update the `CLAUDE.md` target-user line when M2 starts                                                                                            | Generator scope disputes                                                                                    | Docs                                                          |
| ROADMAP-PERF | Performance proposal: add a measured performance block and offline Plan/Today earlier (index done as M1-PRE, PR #11; rollout `docs/engineering/MIGRATION-0023-ROLLOUT.md`) | Add the index fix to M1, offline Plan/Today to M2                                                                                                                       | Known slow paths ship to beta                                                                               | Roadmap M1/M2                                                 |

## 4. Revised roadmap M0–M8

Every milestone has **product (P)**, **technical (T)** and **hardware (H)**
acceptance criteria. H is a PASS from the owner on the Huawei P20 Pro. A PC
test is never called H.

| M                                                      | Content                                                                                                                                                                                                                                                     | Acceptance criteria                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **M0 Product foundation**                              | This document, the contract, ADR-0012 draft and the open decisions                                                                                                                                                                                          | **P**: owner approves §2–§4; M0-OPEN-1..3 decided. **T**: docs on `main` through a reviewed PR. **H**: n/a.                                                                                                                                                                                         |
| **M1 Sport discriminator (Core, invisible)**           | ADR-0012: `owning_domain`, immutable; typed snapshot readers replace the 6 production `as WorkoutPrescriptionV1` casts (ADR-0012 C1); worker and read-model routing; START carries the domain                                                               | **P**: no visible change. **T**: all existing CI green; data fingerprint identical; isolation tests; legacy-client replay. **H**: a full Strength workout on the phone, offline and online, unchanged (regression PASS).                                                                            |
| **M2 Sport context and onboarding**                    | SportEnrollment (A); per-sport experience (B); product mode (rename decision); active-sport context and propagation shell (F); onboarding for a new user with Beginner, Intermediate or Advanced. No generator yet: a clear "plan not available yet" state. | **P**: a new user can choose a primary sport, add another, and set experience per sport and product mode. **T**: constraints from A and B, API contracts, migration tests. **H**: onboarding completed on the phone; sport switch shows correct empty states.                                       |
| **M3 Complete workout lifecycle (Core)**               | Session phases WARM_UP · MAIN · COOLDOWN (MS-13); skip and done outcomes; sync command for the phase; Strength warm-up sets labelled "W"; one duration estimate (`duration/v2`) including phases                                                            | **P**: owner approves the UX. **T**: phases are domain-neutral; FF can reuse them; legacy sessions without phases stay valid. **H**: a workout with warm-up and cooldown, done and skipped, synced.                                                                                                 |
| **M4 Strength profile and catalog V2**                 | StrengthTrainingProfile (goals, equipment, baselines, limitations); catalog V2 with patterns, muscles, roles and isolation exercises plus substitutions; planned target RIR                                                                                 | **P**: profile questions approved. **T**: catalog validation; equipment adaptation works for new exercises; Strength engines unchanged. **H**: profile entry on the phone.                                                                                                                          |
| **M5 Strength Program Generator V1**                   | Deterministic and explainable. **Scope includes Beginner 2–3 days full-body**, Intermediate and Advanced at 3 days full-body and 4 days Upper/Lower. Generates phases and warm-up sets. Block end leads to the next block.                                  | **P**: golden profiles reviewed by a coach, at least one per experience level × days. **T**: snapshot tests on the profile matrix; volume and balance validators; no fixture in the product path. **H**: generated plan for a Beginner on 2 days and an Intermediate on 4 days; 6-week walkthrough. |
| **M6 Sport-specific Progress and Strength completion** | Per-sport Progress shell; Strength Progress V2 (volume per muscle, PRs, block review)                                                                                                                                                                       | **P**: approved metrics. **T**: isolation tests across sports. **H**: Progress review on the phone.                                                                                                                                                                                                 |
| **M7 Functional Fitness FF-001**                       | Per ADR-0011 once accepted: own definitions, results and commands behind a feature gate                                                                                                                                                                     | **P**: FF-001 open decisions closed. **T**: FF added without editing Strength engines (diff check); Strength regression suite unchanged. **H**: an FF For Time workout plus a Strength workout on the same device, isolated.                                                                        |
| **M8 Athlete Memory, Coach, Running, Combat**          | Each with its own ADR                                                                                                                                                                                                                                       | Defined per ADR                                                                                                                                                                                                                                                                                     |

## 5. Criteria to approve the first implementation block (M1)

The block can start only when **all** of the following hold. State 2026-12-17: 1–3 DONE (summary §10; M0-OPEN-3 direction approved 2026-12-15, enforcement in M2 per R7), 4 OPEN (docs PR in review), 5–6 apply to the implementation. M1-PRE (index) is merged as PR #11 (`c82af51`) but not rolled out to any live DB.

1. The owner approves this model (§2–§3) and M0-OPEN-2 and M0-OPEN-3.
2. M0-OPEN-1 is resolved (done 2026-12-14: V1 reconciled) and the owner
   signs off CONFLICT-1 and CONFLICT-2.
3. ADR-0012 is moved from DRAFT to ACCEPTED, including:
   - the enum value set (STRENGTH only in M1);
   - the immutability mechanism;
   - the reader inventory.
4. The docs branch is merged to `main` through a reviewed PR.
5. M1 is implemented on a new worktree from `origin/main`:
   - the protected checkout is untouched;
   - the QA DB is used only through a _copy_;
   - WALK02 and WALK04 are untouched.
6. Verified backup and test plan:
   - fingerprint before and after on a copy of the QA DB;
   - fresh migration from zero;
   - legacy-client replay;
   - Huawei regression scenario written in advance.
