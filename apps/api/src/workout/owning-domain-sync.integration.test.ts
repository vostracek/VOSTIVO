import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { PgBoss } from "pg-boss";
import {
  athleteProfiles,
  createDatabaseClient,
  performedExercises,
  performedSets,
  users,
  workoutChangeCursor,
  workoutCommandReceipts,
  workoutSessions,
  type Database,
} from "@vostivo/database";
import { createEntityId, type WorkoutPrescriptionV1 } from "@vostivo/domain";
import {
  DOMAIN_NOT_ENABLED,
  type CompleteSetCommandV1,
  type FinishWorkoutSessionCommandV1,
  type ReopenSetCommandV1,
  type StartWorkoutSessionCommandV1,
  type WorkoutCommandV1,
} from "@vostivo/contracts";
import { PROGRESSION_EVALUATE_SESSION_QUEUE_V1, ensureProgressionEvaluateSessionQueues } from "@vostivo/progression-application";
import { WorkoutSyncService } from "./workout-sync.service.js";
import type { SyncWorkoutCommandsRequestDto } from "./dto/workout-command.dto.js";
import { requireDisposableDatabaseUrl } from "../../../../packages/test-fixtures/src/assert-disposable-test-database.js";

/**
 * ADR-0012 M1 Slice 2 — sync backward compatibility through the real
 * WorkoutSyncService on a disposable migrated database: an old client's
 * outbox (no owningDomain) keeps working exactly as before, an unknown or
 * disabled domain is refused PER COMMAND with the rest of the batch applied,
 * and duplicate / late / stale commands keep their pre-Slice-2 outcomes.
 */
const DATABASE_URL = requireDisposableDatabaseUrl("DATABASE_URL");

const PRESCRIPTION: WorkoutPrescriptionV1 = {
  schemaVersion: 1,
  prescriptionId: "owning-domain-sync-unplanned",
  name: "Push",
  exercises: [
    {
      prescriptionExerciseId: "ex-1",
      exerciseRef: "bench-press",
      displayName: "Bench Press",
      order: 0,
      sets: [
        { prescriptionSetId: "set-1", order: 0, targetReps: { kind: "EXACT", reps: 10 }, targetLoad: null, restSeconds: null, setType: "WORKING" },
        { prescriptionSetId: "set-2", order: 1, targetReps: { kind: "EXACT", reps: 10 }, targetLoad: null, restSeconds: null, setType: "WORKING" },
      ],
    },
  ],
};

/** Exactly what the M1 mobile outbox stores: no owningDomain key at all. */
function legacyStart(): StartWorkoutSessionCommandV1 {
  const nowIso = new Date().toISOString();
  return { commandId: createEntityId(), type: "START_WORKOUT_SESSION_V1", schemaVersion: 1, createdAt: nowIso, workoutSessionId: createEntityId(), prescription: PRESCRIPTION, startedAt: nowIso };
}

function complete(workoutSessionId: string, performedExerciseId: string, overrides: Partial<CompleteSetCommandV1> = {}): CompleteSetCommandV1 {
  const nowIso = new Date().toISOString();
  return {
    commandId: createEntityId(),
    type: "COMPLETE_SET_V1",
    schemaVersion: 1,
    createdAt: nowIso,
    workoutSessionId,
    performedExerciseId,
    prescriptionExerciseId: "ex-1",
    exerciseRef: "bench-press",
    exerciseDisplayName: "Bench Press",
    exerciseOrder: 0,
    performedSetId: createEntityId(),
    prescriptionSetId: "set-1",
    setOrder: 0,
    actualReps: 10,
    actualLoad: { kind: "EXTERNAL_WEIGHT", amountMilli: 60000, unit: "KG", basis: "TOTAL" },
    setType: "WORKING",
    revision: 1,
    completedAt: nowIso,
    sessionSeq: 1,
    ...overrides,
  };
}

function reopen(performedSetId: string, revision: number, sessionSeq: number): ReopenSetCommandV1 {
  return { commandId: createEntityId(), type: "REOPEN_SET_V1", schemaVersion: 1, createdAt: new Date().toISOString(), performedSetId, revision, sessionSeq };
}

function finish(workoutSessionId: string, finishSeq: number): FinishWorkoutSessionCommandV1 {
  const nowIso = new Date().toISOString();
  return { commandId: createEntityId(), type: "FINISH_WORKOUT_SESSION_V1", schemaVersion: 1, createdAt: nowIso, workoutSessionId, completedAt: nowIso, finishSeq };
}

describe("ADR-0012 M1 Slice 2 — sync compatibility of owningDomain (real Postgres, real WorkoutSyncService)", () => {
  let db: Database;
  let boss: PgBoss;
  const userIds: string[] = [];

  beforeAll(async () => {
    db = createDatabaseClient(DATABASE_URL);
    boss = new PgBoss({ connectionString: DATABASE_URL, migrate: false, supervise: false, schedule: false });
    await boss.start();
    await ensureProgressionEvaluateSessionQueues(boss);
  });

  afterAll(async () => {
    if (userIds.length > 0) {
      const sessionIds = (await db.select({ id: workoutSessions.id }).from(workoutSessions).where(inArray(workoutSessions.userId, userIds))).map((row) => row.id);
      if (sessionIds.length > 0) {
        const exerciseIds = (await db.select({ id: performedExercises.id }).from(performedExercises).where(inArray(performedExercises.workoutSessionId, sessionIds))).map((row) => row.id);
        if (exerciseIds.length > 0) await db.delete(performedSets).where(inArray(performedSets.performedExerciseId, exerciseIds));
        await db.delete(performedExercises).where(inArray(performedExercises.workoutSessionId, sessionIds));
      }
      await db.delete(workoutChangeCursor).where(inArray(workoutChangeCursor.userId, userIds));
      await db.delete(workoutCommandReceipts).where(inArray(workoutCommandReceipts.userId, userIds));
      await db.delete(workoutSessions).where(inArray(workoutSessions.userId, userIds));
      await db.delete(athleteProfiles).where(inArray(athleteProfiles.userId, userIds));
      await db.delete(users).where(inArray(users.id, userIds));
    }
    await boss.stop();
  });

  async function athlete(): Promise<string> {
    const userId = createEntityId();
    await db.insert(users).values({ id: userId, status: "ACTIVE" });
    await db.insert(athleteProfiles).values({ id: createEntityId(), userId, experienceMode: "GUIDED", unitSystem: "METRIC" });
    userIds.push(userId);
    return userId;
  }

  function sync(userId: string, commands: readonly (WorkoutCommandV1 | Record<string, unknown>)[]) {
    return new WorkoutSyncService(db, boss).syncCommands(userId, { ownerUserId: userId, commands } as unknown as SyncWorkoutCommandsRequestDto);
  }

  async function receipt(userId: string, commandId: string) {
    return db.select().from(workoutCommandReceipts).where(and(eq(workoutCommandReceipts.userId, userId), eq(workoutCommandReceipts.commandId, commandId)));
  }

  async function domainOf(sessionId: string): Promise<string | undefined> {
    return (await db.select({ owningDomain: workoutSessions.owningDomain }).from(workoutSessions).where(eq(workoutSessions.id, sessionId)))[0]?.owningDomain;
  }

  async function jobsFor(sessionId: string): Promise<number> {
    const rows = await db.execute<{ n: number }>(
      `SELECT count(*)::int AS n FROM pgboss.job WHERE name = '${PROGRESSION_EVALUATE_SESSION_QUEUE_V1}' AND data->>'workoutSessionId' = '${sessionId}'` as never,
    );
    return (rows as unknown as { n: number }[])[0]!.n;
  }

  it("M1S2-SYNC-001: an old client's full outbox (START without owningDomain -> sets -> reopen -> FINISH) is APPLIED; the session is STRENGTH and progression is enqueued as before", async () => {
    const userId = await athlete();
    const start = legacyStart();
    expect(start).not.toHaveProperty("owningDomain");
    const exerciseId = createEntityId();
    const set1 = complete(start.workoutSessionId, exerciseId);
    const set2 = complete(start.workoutSessionId, exerciseId, { prescriptionSetId: "set-2", setOrder: 1, sessionSeq: 2 });
    const reopenSet2 = reopen(set2.performedSetId, 2, 3);
    const recompleteSet2 = complete(start.workoutSessionId, exerciseId, { prescriptionSetId: "set-2", setOrder: 1, performedSetId: set2.performedSetId, actualReps: 9, revision: 3, sessionSeq: 4 });
    const done = finish(start.workoutSessionId, 4);

    const response = await sync(userId, [start, set1, set2, reopenSet2, recompleteSet2, done]);

    expect(response.acknowledgements.map((ack) => ack.outcome)).toEqual(["APPLIED", "APPLIED", "APPLIED", "APPLIED", "APPLIED", "APPLIED"]);
    expect(response.acknowledgements.every((ack) => ack.reason === undefined)).toBe(true);
    expect(await domainOf(start.workoutSessionId)).toBe("STRENGTH");
    const sets = await db.select().from(performedSets).where(eq(performedSets.performedExerciseId, exerciseId));
    expect(sets.map((set) => [set.actualReps, set.revision]).sort()).toEqual([[10, 1], [9, 3]].sort());
    expect(await jobsFor(start.workoutSessionId)).toBe(1);
  });

  it("M1S2-SYNC-002: START with an explicit owningDomain STRENGTH behaves exactly like the legacy START", async () => {
    const userId = await athlete();
    const start = { ...legacyStart(), owningDomain: "STRENGTH" as const };
    expect((await sync(userId, [start])).acknowledgements).toEqual([{ commandId: start.commandId, outcome: "APPLIED" }]);
    expect(await domainOf(start.workoutSessionId)).toBe("STRENGTH");
  });

  it("M1S2-SYNC-003: a START for a disabled/unknown domain is REJECTED per command (DOMAIN_NOT_ENABLED, no session, no receipt); every other command in the batch is APPLIED", async () => {
    const userId = await athlete();
    const foreignFf = { ...legacyStart(), owningDomain: "FUNCTIONAL_FITNESS" };
    const foreignUnknown = { ...legacyStart(), owningDomain: "TEST_UNKNOWN_DOMAIN" };
    const start = legacyStart();
    const set1 = complete(start.workoutSessionId, createEntityId());

    const response = await sync(userId, [foreignFf, start, foreignUnknown, set1]);

    expect(response.acknowledgements).toEqual([
      { commandId: foreignFf.commandId, outcome: "REJECTED", reason: DOMAIN_NOT_ENABLED },
      { commandId: start.commandId, outcome: "APPLIED" },
      { commandId: foreignUnknown.commandId, outcome: "REJECTED", reason: DOMAIN_NOT_ENABLED },
      { commandId: set1.commandId, outcome: "APPLIED" },
    ]);
    for (const refused of [foreignFf, foreignUnknown]) {
      expect(await db.select().from(workoutSessions).where(eq(workoutSessions.id, refused.workoutSessionId))).toEqual([]);
      expect(await receipt(userId, refused.commandId)).toEqual([]);
    }
    expect(await db.select().from(performedSets).where(eq(performedSets.id, set1.performedSetId))).toHaveLength(1);

    // A retry of the refused command is refused again, identically (stateless, deterministic).
    expect((await sync(userId, [foreignFf])).acknowledgements).toEqual([{ commandId: foreignFf.commandId, outcome: "REJECTED", reason: DOMAIN_NOT_ENABLED }]);
  });

  it("M1S2-SYNC-004: duplicate, late-but-causal, stale and post-FINISH commands keep their pre-Slice-2 outcomes; stored sets are never lost or reverted", async () => {
    const userId = await athlete();
    const start = legacyStart();
    const exerciseId = createEntityId();
    const set1 = complete(start.workoutSessionId, exerciseId);
    const reopenSet1 = reopen(set1.performedSetId, 2, 2);
    const lateSet2 = complete(start.workoutSessionId, exerciseId, { prescriptionSetId: "set-2", setOrder: 1, sessionSeq: 3 });
    const done = finish(start.workoutSessionId, 4);

    // FINISH arrives before the late (causally earlier) set 2.
    expect((await sync(userId, [start, set1, reopenSet1, done])).acknowledgements.map((ack) => ack.outcome)).toEqual(["APPLIED", "APPLIED", "APPLIED", "APPLIED"]);
    const jobsAfterFinish = await jobsFor(start.workoutSessionId);
    expect(jobsAfterFinish).toBe(1);

    // Lost-ACK replay of the whole batch + the late set: duplicates answered from receipts, late set applied.
    const replay = await sync(userId, [start, set1, reopenSet1, done, lateSet2]);
    expect(replay.acknowledgements.map((ack) => ack.outcome)).toEqual(["DUPLICATE", "DUPLICATE", "DUPLICATE", "DUPLICATE", "APPLIED"]);
    expect(await jobsFor(start.workoutSessionId)).toBe(jobsAfterFinish + 1); // late-but-causal set re-enqueues (Strength)

    // A stale (older revision) re-complete of set 1 never reverts the reopened row.
    const staleSet1 = complete(start.workoutSessionId, exerciseId, { performedSetId: set1.performedSetId, revision: 1, sessionSeq: 4, commandId: createEntityId() }); // its own unclaimed seq <= finishSeq
    expect((await sync(userId, [staleSet1])).acknowledgements[0]?.outcome).toBe("STALE");
    expect((await db.select().from(performedSets).where(eq(performedSets.id, set1.performedSetId)))[0]).toMatchObject({ revision: 2, completionState: "REOPENED" });

    // A genuinely new post-FINISH mutation is refused (causal boundary), the session domain is untouched.
    const postFinish = complete(start.workoutSessionId, exerciseId, { prescriptionSetId: "set-2", setOrder: 1, performedSetId: createEntityId(), sessionSeq: 5 });
    expect((await sync(userId, [postFinish])).acknowledgements[0]?.outcome).toBe("REJECTED");
    expect(await db.select().from(performedSets).where(eq(performedSets.id, postFinish.performedSetId))).toEqual([]);
    expect(await domainOf(start.workoutSessionId)).toBe("STRENGTH");
  });
});
