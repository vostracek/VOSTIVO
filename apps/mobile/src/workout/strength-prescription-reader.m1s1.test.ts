import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { sql } from "drizzle-orm";
import {
  createEntityId,
  StrengthPrescriptionReadFailure,
  type WorkoutPrescriptionV1,
} from "@vostivo/domain";
import {
  openTestLocalDatabase,
  type TestDatabaseConnection,
} from "../local-database/testing/node-sqlite-database";
import { WorkoutRepository } from "./workout-repository";

/**
 * ADR-0012 M1 Slice 1 — the mobile logger reads its stored prescription
 * through the shared typed reader. Real repository SQL on a real
 * file-backed SQLite; all data synthetic.
 */
const PRESCRIPTION: WorkoutPrescriptionV1 = {
  schemaVersion: 1,
  prescriptionId: "m1s1-prescription",
  name: "M1S1 Upper",
  exercises: [
    {
      prescriptionExerciseId: "m1s1-ex-1",
      exerciseRef: "bench-press",
      displayName: "Bench Press",
      order: 0,
      sets: [
        {
          prescriptionSetId: "m1s1-set-1",
          order: 0,
          targetReps: { kind: "RANGE", minReps: 8, maxReps: 12 },
          targetLoad: null,
          restSeconds: 90,
          setType: "WORKING",
        },
      ],
    },
  ],
};

/** Exactly what a pre-setType local snapshot looks like: no `setType` key on any set. */
const LEGACY_JSON = JSON.stringify({
  ...PRESCRIPTION,
  exercises: PRESCRIPTION.exercises.map((exercise) => ({
    ...exercise,
    sets: exercise.sets.map(({ setType: _omitted, ...set }) => set),
  })),
});

describe("M1 Slice 1 — mobile logger on the typed Strength prescription reader (real local SQLite)", () => {
  let path: string;
  let connection: TestDatabaseConnection;
  let repository: WorkoutRepository;

  beforeEach(() => {
    path = `${tmpdir()}/vostivo-m1s1-${createEntityId()}.db`;
    connection = openTestLocalDatabase(path);
    const db = connection.db;
    repository = new WorkoutRepository(() => Promise.resolve(db));
  });

  afterEach(() => {
    connection.close();
    rmSync(path, { force: true });
  });

  async function startWithStoredJson(json: string): Promise<string> {
    const outcome = await repository.startWorkoutSession(PRESCRIPTION);
    if (outcome.status !== "STARTED") throw new Error("expected STARTED");
    connection.db.run(
      sql`UPDATE local_workout_sessions SET prescription_json = ${json} WHERE id = ${outcome.session.id}`,
    );
    return outcome.session.id;
  }

  it("M1S1-MOBILE-001: an ACTIVE session with a legacy snapshot (no setType) loads with WORKING and completeSet() still writes its outbox command", async () => {
    const sessionId = await startWithStoredJson(LEGACY_JSON);

    const active = await repository.getActiveWorkoutSession();
    expect(active?.prescription.exercises[0]?.sets[0]?.setType).toBe("WORKING");

    const completed = await repository.completeSet({
      workoutSessionId: sessionId,
      prescriptionExerciseId: "m1s1-ex-1",
      exerciseRef: "bench-press",
      exerciseDisplayName: "Bench Press",
      exerciseOrder: 0,
      prescriptionSetId: "m1s1-set-1",
      setOrder: 0,
      actualReps: 10,
      actualLoad: { kind: "EXTERNAL_WEIGHT", amountMilli: 60000, unit: "KG", basis: "TOTAL" },
      setType: active!.prescription.exercises[0]!.sets[0]!.setType,
    });
    expect(completed.status).toBe("COMPLETED");

    const commandTypes = connection.db
      .all<{ command_type: string }>(
        sql`SELECT command_type FROM sync_outbox ORDER BY created_at ASC, rowid ASC`,
      )
      .map((row) => row.command_type);
    expect(commandTypes).toEqual(["START_WORKOUT_SESSION_V1", "COMPLETE_SET_V1"]);
  });

  it("M1S1-MOBILE-002: the stored snapshot is never rewritten by reading it", async () => {
    const sessionId = await startWithStoredJson(LEGACY_JSON);
    await repository.getActiveWorkoutSession();
    const stored = connection.db.get<{ prescription_json: string }>(
      sql`SELECT prescription_json FROM local_workout_sessions WHERE id = ${sessionId}`,
    );
    expect(stored?.prescription_json).toBe(LEGACY_JSON);
  });

  it("M1S1-MOBILE-003: a structurally unreadable stored snapshot surfaces a typed failure (previously an untyped TypeError at the same point)", async () => {
    await startWithStoredJson(JSON.stringify({ name: "Broken" }));
    await expect(repository.getActiveWorkoutSession()).rejects.toBeInstanceOf(
      StrengthPrescriptionReadFailure,
    );
  });
});
