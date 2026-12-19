import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NotFoundException } from "@nestjs/common";
import { eq } from "drizzle-orm";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { PgBoss } from "pg-boss";
import {
  athleteProfiles,
  createDatabaseClient,
  plannedExercises,
  plannedSets,
  plannedWorkouts,
  programVersions,
  progressionDecisions,
  trainingBlocks,
  trainingCycles,
  users,
  workoutCommandReceipts,
  type Database,
} from "@vostivo/database";
import { createEntityId, type WorkoutPrescriptionV1 } from "@vostivo/domain";
import { SESSION_DOMAIN_MISMATCH, type CompleteSetCommandV1, type StartWorkoutSessionCommandV1 } from "@vostivo/contracts";
import {
  PROGRESSION_EVALUATE_SESSION_QUEUE_V1,
  ProgressionEvaluationService,
  WorkoutHistoryService,
  ensureProgressionEvaluateSessionQueues,
  findCanonicalOccurrenceSessions,
} from "@vostivo/progression-application";
import { systemClock } from "../common/clock.js";
import { PlanReadService } from "../plan/plan-read.service.js";
import { AvailableTimePreviewService } from "../plan/available-time-preview.service.js";
import { resolveEquipmentAdaptationTarget } from "../plan/equipment-adaptation-preview.service.js";
import { resolveSubstituteWorkingLoad } from "../plan/effective-equipment-adaptation.js";
import { findCompletedToday } from "../plan/completed-today.js";
import { ProgressReadService } from "../progress/progress-read.service.js";
import { resolveActiveProgram } from "../schedule/athlete-schedule-context.js";
import { processWorkoutCommand } from "./workout-command-processing.js";
import { requireDisposableDatabaseUrl } from "../../../../packages/test-fixtures/src/assert-disposable-test-database.js";

/**
 * ADR-0012 §5 / §8 isolation proof — "a synthetic non-STRENGTH session
 * (test-only enum value, in a test schema) never enqueues and never
 * produces a decision", plus SESSION_DOMAIN_MISMATCH and every Strength
 * reader ignoring another domain's rows.
 *
 * The production enum holds only STRENGTH, so another domain cannot exist in
 * any real database. This suite runs in its OWN scratch database (created
 * here, dropped afterwards) that is fully migrated and then given one
 * test-only label, `TEST_ONLY_FOREIGN_DOMAIN`. It is never a production value
 * and never appears in a migration. Foreign rows are inserted directly
 * (insert is allowed; only UPDATE of owning_domain is forbidden).
 */
const MIGRATION_DATABASE_URL = requireDisposableDatabaseUrl("MIGRATION_DATABASE_URL");
const MIGRATIONS_DIR = new URL("../../../../packages/database/drizzle/", import.meta.url).pathname;
const FOREIGN = "TEST_ONLY_FOREIGN_DOMAIN";

interface Athlete {
  readonly userId: string;
  readonly athleteProfileId: string;
}

interface Plan {
  readonly programId: string;
  readonly workoutId: string;
  readonly benchId: string;
  readonly benchSetIds: readonly string[];
}

const TODAY = new Date().toISOString().slice(0, 10);

function prescription(plan: Plan | null, sessionLabel: string): WorkoutPrescriptionV1 {
  return {
    schemaVersion: 1,
    prescriptionId: plan?.workoutId ?? `unplanned-${sessionLabel}`,
    name: "Upper",
    exercises: [
      {
        prescriptionExerciseId: plan?.benchId ?? "ex-1",
        exerciseRef: "bench-press",
        displayName: "Bench Press",
        order: 1,
        sets: (plan?.benchSetIds ?? ["s-1", "s-2", "s-3"]).map((id, index) => ({
          prescriptionSetId: id,
          order: index + 1,
          targetReps: { kind: "RANGE", minReps: 8, maxReps: 12 },
          targetLoad: { kind: "EXTERNAL_WEIGHT", amountMilli: 60000, unit: "KG", basis: "TOTAL" },
          restSeconds: 90,
          setType: "WORKING",
        })),
      },
    ],
  };
}

describe("ADR-0012 Strength isolation from another training domain (scratch real Postgres, test-only enum label)", () => {
  const scratchName = `vostivo_owning_domain_iso_${process.pid}_${Date.now()}`;
  let admin: postgres.Sql;
  let sql: postgres.Sql;
  let db: Database;
  let boss: PgBoss;
  let scratchUrl: string;

  beforeAll(async () => {
    admin = postgres(MIGRATION_DATABASE_URL, { max: 1, onnotice: () => {} });
    await admin.unsafe(`CREATE DATABASE "${scratchName}"`);
    const url = new URL(MIGRATION_DATABASE_URL);
    url.pathname = `/${scratchName}`;
    scratchUrl = url.toString();
    sql = postgres(scratchUrl, { max: 1, onnotice: () => {} });
    await migrate(drizzle(sql), { migrationsFolder: MIGRATIONS_DIR });
    await sql.unsafe(`ALTER TYPE app.training_domain ADD VALUE '${FOREIGN}'`);
    db = createDatabaseClient(scratchUrl);
    boss = new PgBoss({ connectionString: scratchUrl, migrate: true, supervise: false, schedule: false });
    await boss.start();
    await ensureProgressionEvaluateSessionQueues(boss);
  }, 60_000);

  afterAll(async () => {
    await boss?.stop();
    await sql?.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`);
    await admin?.end();
  });

  async function athlete(): Promise<Athlete> {
    const userId = createEntityId();
    const athleteProfileId = createEntityId();
    await db.insert(users).values({ id: userId, status: "ACTIVE" });
    await db.insert(athleteProfiles).values({ id: athleteProfileId, userId, experienceMode: "GUIDED", unitSystem: "METRIC", trainingTimeZone: "UTC" });
    return { userId, athleteProfileId };
  }

  async function plan(owner: Athlete, domain: "STRENGTH" | typeof FOREIGN): Promise<Plan> {
    const programId = createEntityId();
    await sql`INSERT INTO app.programs (id, athlete_profile_id, name, status, owning_domain) VALUES (${programId}, ${owner.athleteProfileId}, ${`${domain} program`}, 'ACTIVE', ${domain})`;
    const [version] = await db.insert(programVersions).values({ id: createEntityId(), programId, versionNumber: 1, status: "ACTIVE", activatedAt: new Date() }).returning();
    const [block] = await db.insert(trainingBlocks).values({ id: createEntityId(), programVersionId: version!.id, name: "Block", goal: "Hypertrophy", orderIndex: 1, cycleCount: 1, focusAreas: [] }).returning();
    const [cycle] = await db.insert(trainingCycles).values({ id: createEntityId(), trainingBlockId: block!.id, orderIndex: 1, startDate: TODAY, endDate: TODAY }).returning();
    const [workout] = await db
      .insert(plannedWorkouts)
      .values({ id: createEntityId(), trainingCycleId: cycle!.id, name: "Upper", focus: "Push", orderIndex: 1, scheduledDate: TODAY, estimatedDurationMinutes: 45, status: "PLANNED" })
      .returning();
    const benchId = createEntityId();
    await db.insert(plannedExercises).values({ id: benchId, plannedWorkoutId: workout!.id, exerciseRef: "bench-press", displayName: "Bench Press", orderIndex: 1, priorityTier: "TIER_1", minimumWorkingSets: 1 });
    const benchSetIds = [createEntityId(), createEntityId(), createEntityId()];
    for (const [index, id] of benchSetIds.entries()) {
      await db.insert(plannedSets).values({ id, plannedExerciseId: benchId, orderIndex: index + 1, targetRepsMin: 8, targetRepsMax: 12, restSeconds: 90, setType: "WORKING", loadKind: "EXTERNAL_WEIGHT", loadAmountMilli: 60000, loadUnit: "KG", loadBasis: "TOTAL" });
    }
    return { programId, workoutId: workout!.id, benchId, benchSetIds };
  }

  /** A session of the given domain written directly (the only way another domain's row can exist), with performed sets when COMPLETED. */
  async function directSession(
    owner: Athlete,
    domain: "STRENGTH" | typeof FOREIGN,
    options: { readonly status: "ACTIVE" | "COMPLETED"; readonly plan?: Plan; readonly claim?: boolean; readonly reps?: readonly number[] },
  ): Promise<{ readonly sessionId: string; readonly performedExerciseId: string | null; readonly setIds: readonly string[] }> {
    const sessionId = createEntityId();
    const snapshot = prescription(options.plan ?? null, sessionId);
    await sql`INSERT INTO app.workout_sessions (id, user_id, prescription_snapshot, started_at, status, completed_at, finish_seq, owning_domain)
              VALUES (${sessionId}, ${owner.userId}, ${JSON.stringify(snapshot)}::jsonb, now() - interval '1 hour',
                      ${options.status}, CASE WHEN ${options.status} = 'COMPLETED' THEN now() END, ${options.status === "COMPLETED" ? 3 : null}, ${domain})`;
    if (options.claim === true && options.plan !== undefined) {
      await sql`INSERT INTO app.planned_workout_occurrence_claims (id, user_id, planned_workout_id, canonical_workout_session_id) VALUES (${createEntityId()}, ${owner.userId}, ${options.plan.workoutId}, ${sessionId})`;
    }
    if (options.reps === undefined) return { sessionId, performedExerciseId: null, setIds: [] };
    const performedExerciseId = createEntityId();
    const exercise = snapshot.exercises[0]!;
    await sql`INSERT INTO app.performed_exercises (id, workout_session_id, prescription_exercise_id, exercise_ref, display_name, order_index) VALUES (${performedExerciseId}, ${sessionId}, ${exercise.prescriptionExerciseId}, 'bench-press', 'Bench Press', 1)`;
    const setIds: string[] = [];
    for (const [index, reps] of options.reps.entries()) {
      const setId = createEntityId();
      setIds.push(setId);
      await sql`INSERT INTO app.performed_sets (id, performed_exercise_id, prescription_set_id, order_index, actual_reps, load_kind, load_amount_milli, load_unit, load_basis, completion_state, completed_at, revision, set_type)
                VALUES (${setId}, ${performedExerciseId}, ${exercise.sets[index]?.prescriptionSetId ?? null}, ${index + 1}, ${reps}, 'EXTERNAL_WEIGHT', 70000, 'KG', 'TOTAL', 'COMPLETED', now(), 1, 'WORKING')`;
    }
    return { sessionId, performedExerciseId, setIds };
  }

  async function evaluationJobs(sessionId: string): Promise<number> {
    const [row] = await sql`SELECT count(*)::int AS n FROM pgboss.job WHERE name = ${PROGRESSION_EVALUATE_SESSION_QUEUE_V1} AND data->>'workoutSessionId' = ${sessionId}`;
    return row!.n as number;
  }

  function completeCommand(sessionId: string, performedExerciseId: string, sessionSeq: number): CompleteSetCommandV1 {
    return {
      commandId: createEntityId(),
      type: "COMPLETE_SET_V1",
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      workoutSessionId: sessionId,
      performedExerciseId,
      prescriptionExerciseId: "ex-1",
      exerciseRef: "bench-press",
      exerciseDisplayName: "Bench Press",
      exerciseOrder: 1,
      performedSetId: createEntityId(),
      prescriptionSetId: "s-1",
      setOrder: 1,
      actualReps: 10,
      actualLoad: { kind: "EXTERNAL_WEIGHT", amountMilli: 60000, unit: "KG", basis: "TOTAL" },
      setType: "WORKING",
      revision: 1,
      completedAt: new Date().toISOString(),
      sessionSeq,
    };
  }

  it("M1S2-ISO-001: COMPLETE_SET_V1 into another domain's session -> per-command REJECTED (SESSION_DOMAIN_MISMATCH), receipt kept, nothing performed is written", async () => {
    const owner = await athlete();
    const { sessionId } = await directSession(owner, FOREIGN, { status: "ACTIVE" });
    const command = completeCommand(sessionId, createEntityId(), 1);

    const ack = await processWorkoutCommand(db, boss, owner.userId, command);
    expect(ack).toEqual({ commandId: command.commandId, outcome: "REJECTED", reason: SESSION_DOMAIN_MISMATCH });
    const [receipt] = await db.select().from(workoutCommandReceipts).where(eq(workoutCommandReceipts.commandId, command.commandId));
    expect(receipt?.outcome).toBe("REJECTED");
    expect(await sql`SELECT 1 FROM app.performed_exercises WHERE workout_session_id = ${sessionId}`).toHaveLength(0);
    // A replay is answered from the receipt — still REJECTED, still nothing written.
    expect((await processWorkoutCommand(db, boss, owner.userId, command)).outcome).toBe("REJECTED");
    expect(await sql`SELECT 1 FROM app.performed_sets WHERE id = ${command.performedSetId}`).toHaveLength(0);
  });

  it("M1S2-ISO-002: REOPEN_SET_V1 of a set in another domain's session -> REJECTED (SESSION_DOMAIN_MISMATCH), the set is unchanged", async () => {
    const owner = await athlete();
    const { setIds } = await directSession(owner, FOREIGN, { status: "ACTIVE", reps: [10] });
    const ack = await processWorkoutCommand(db, boss, owner.userId, {
      commandId: createEntityId(),
      type: "REOPEN_SET_V1",
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      performedSetId: setIds[0]!,
      revision: 2,
      sessionSeq: 2,
    });
    expect(ack.outcome).toBe("REJECTED");
    expect(ack.reason).toBe(SESSION_DOMAIN_MISMATCH);
    expect((await sql`SELECT completion_state, revision FROM app.performed_sets WHERE id = ${setIds[0]!}`)[0]).toEqual({ completion_state: "COMPLETED", revision: 1 });
  });

  it("M1S2-ISO-003: FINISH of another domain's session completes it but NEVER enqueues Strength progression; a Strength FINISH still does", async () => {
    const owner = await athlete();
    const foreign = await directSession(owner, FOREIGN, { status: "ACTIVE", reps: [12, 12, 12] });
    const strength = await directSession(owner, "STRENGTH", { status: "ACTIVE", reps: [12, 12, 12] });
    for (const sessionId of [foreign.sessionId, strength.sessionId]) {
      const ack = await processWorkoutCommand(db, boss, owner.userId, {
        commandId: createEntityId(),
        type: "FINISH_WORKOUT_SESSION_V1",
        schemaVersion: 1,
        createdAt: new Date().toISOString(),
        workoutSessionId: sessionId,
        completedAt: new Date().toISOString(),
        finishSeq: 3,
      });
      expect(ack.outcome).toBe("APPLIED");
    }
    expect((await sql`SELECT status, owning_domain FROM app.workout_sessions WHERE id = ${foreign.sessionId}`)[0]).toEqual({ status: "COMPLETED", owning_domain: FOREIGN });
    expect(await evaluationJobs(foreign.sessionId)).toBe(0);
    expect(await evaluationJobs(strength.sessionId)).toBe(1); // the query really sees enqueued jobs
  });

  it("M1S2-ISO-004: a replayed START can never re-label an existing session's domain", async () => {
    const owner = await athlete();
    const { sessionId } = await directSession(owner, FOREIGN, { status: "ACTIVE" });
    const start: StartWorkoutSessionCommandV1 = {
      commandId: createEntityId(),
      type: "START_WORKOUT_SESSION_V1",
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      workoutSessionId: sessionId,
      prescription: prescription(null, sessionId),
      startedAt: new Date().toISOString(),
    };
    expect((await processWorkoutCommand(db, boss, owner.userId, start)).outcome).toBe("REJECTED");
    expect((await sql`SELECT owning_domain FROM app.workout_sessions WHERE id = ${sessionId}`)[0]?.owning_domain).toBe(FOREIGN);
  });

  it("M1S2-ISO-005: a Strength START with planned provenance from another domain's program is REJECTED (no session, no claim)", async () => {
    const owner = await athlete();
    const foreignPlan = await plan(owner, FOREIGN);
    const sessionId = createEntityId();
    const ack = await processWorkoutCommand(db, boss, owner.userId, {
      commandId: createEntityId(),
      type: "START_WORKOUT_SESSION_V1",
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      workoutSessionId: sessionId,
      prescription: prescription(foreignPlan, sessionId),
      startedAt: new Date().toISOString(),
    });
    expect(ack.outcome).toBe("REJECTED");
    expect(await sql`SELECT 1 FROM app.workout_sessions WHERE id = ${sessionId}`).toHaveLength(0);
    expect(await sql`SELECT 1 FROM app.planned_workout_occurrence_claims WHERE planned_workout_id = ${foreignPlan.workoutId}`).toHaveLength(0);
  });

  it("M1S2-ISO-006: progression — another domain's anchor is a final NOT_STRENGTH_DOMAIN skip with no decision; its sets are never Strength evidence or history", async () => {
    const owner = await athlete();
    const history = new WorkoutHistoryService(db);
    const service = new ProgressionEvaluationService(db, history);
    const foreign = await directSession(owner, FOREIGN, { status: "COMPLETED", reps: [12, 12, 12] });

    expect(await service.evaluateAndPersist({ userId: owner.userId }, { workoutSessionId: foreign.sessionId, performedExerciseId: foreign.performedExerciseId! })).toEqual({ status: "NOT_STRENGTH_DOMAIN" });
    expect(await db.select().from(progressionDecisions).where(eq(progressionDecisions.userId, owner.userId))).toHaveLength(0);
    expect(await history.getRecentWorkingExposures({ userId: owner.userId }, "bench-press")).toEqual([]);

    // A later Strength exposure of the same exercise sees ONLY itself as evidence.
    const strength = await directSession(owner, "STRENGTH", { status: "COMPLETED", reps: [10, 10, 10] });
    const outcome = await service.evaluateAndPersist({ userId: owner.userId }, { workoutSessionId: strength.sessionId, performedExerciseId: strength.performedExerciseId! });
    expect(outcome.status).toBe("PERSISTED");
    if (outcome.status !== "PERSISTED") throw new Error("expected PERSISTED");
    expect(outcome.decision.data.evidenceStrength).toBe("SINGLE_EXPOSURE");
    expect((await history.getRecentWorkingExposures({ userId: owner.userId }, "bench-press")).map((set) => set.workoutSessionId)).toEqual([strength.sessionId, strength.sessionId, strength.sessionId]);
    expect(await resolveSubstituteWorkingLoad(db, owner.userId, "bench-press")).toMatchObject({ amountMilli: 70000 }); // from the Strength session only
  });

  it("M1S2-ISO-007: plan readers — another domain's ACTIVE program is never the Strength plan; its planned workouts are 404 for Preview / Available-Time / Equipment", async () => {
    const owner = await athlete();
    const actor = { userId: owner.userId, athleteProfileId: owner.athleteProfileId };
    const foreignPlan = await plan(owner, FOREIGN);
    expect(await resolveActiveProgram(db, owner.athleteProfileId)).toEqual({ kind: "NONE" });

    const strengthPlan = await plan(owner, "STRENGTH");
    // Two ACTIVE programs, but only one Strength one: not AMBIGUOUS.
    expect(await resolveActiveProgram(db, owner.athleteProfileId)).toMatchObject({ kind: "ACTIVE", programId: strengthPlan.programId });

    const planRead = new PlanReadService(db, systemClock);
    expect(await planRead.getWorkoutPreview(actor, foreignPlan.workoutId)).toBeUndefined();
    expect(await planRead.getWorkoutPreview(actor, strengthPlan.workoutId)).toBeDefined();
    const overview = await planRead.getCurrentPlanOverview(actor);
    expect(overview.sessions.flatMap((session) => ("plannedWorkoutId" in session ? [session.plannedWorkoutId] : []))).not.toContain(foreignPlan.workoutId);

    await expect(new AvailableTimePreviewService(db).preview(actor, foreignPlan.workoutId, 30)).rejects.toBeInstanceOf(NotFoundException);
    await expect(resolveEquipmentAdaptationTarget(db, actor, foreignPlan.workoutId, new Date())).rejects.toBeInstanceOf(NotFoundException);
  });

  it("M1S2-ISO-008: Progress, completed-today and occurrence authority never count another domain's session, even one holding a claim", async () => {
    const owner = await athlete();
    const actor = { userId: owner.userId, athleteProfileId: owner.athleteProfileId };
    const strengthPlan = await plan(owner, "STRENGTH");
    const foreign = await directSession(owner, FOREIGN, { status: "COMPLETED", plan: strengthPlan, claim: true, reps: [10, 10, 10] });

    const planRead = new PlanReadService(db, systemClock);
    const progress = new ProgressReadService(db, systemClock, planRead);
    expect((await progress.getWorkoutHistory(actor, {})).items).toEqual([]);
    await expect(progress.getWorkoutDetail(actor, foreign.sessionId)).rejects.toBeInstanceOf(NotFoundException);
    await expect(progress.getExerciseHistory(actor, "bench-press", {})).rejects.toBeInstanceOf(NotFoundException);
    expect((await findCanonicalOccurrenceSessions(db, owner.userId, [strengthPlan.workoutId])).size).toBe(0);
    expect(await findCompletedToday(db, actor, { localDate: TODAY, trainingTimeZone: "UTC" })).toBeUndefined();
  });
});
