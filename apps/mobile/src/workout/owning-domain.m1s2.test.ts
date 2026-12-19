import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { sql } from "drizzle-orm";
import { createEntityId, type WorkoutPrescriptionV1 } from "@vostivo/domain";
import { openTestLocalDatabase, type TestDatabaseConnection } from "../local-database/testing/node-sqlite-database";
import { WorkoutRepository } from "./workout-repository";

/**
 * ADR-0012 M1 Slice 2 (R4) — the M1 mobile client never sends owningDomain:
 * the server derives STRENGTH from its absence, and an unknown key would be a
 * whole-batch 400 on any older API build. Locally the session row carries
 * owning_domain = STRENGTH (local migration 0013, default). Real repository
 * SQL on a real file-backed SQLite; all data synthetic.
 */
const PRESCRIPTION: WorkoutPrescriptionV1 = {
  schemaVersion: 1,
  prescriptionId: "m1s2-prescription",
  name: "M1S2 Upper",
  exercises: [
    {
      prescriptionExerciseId: "m1s2-ex-1",
      exerciseRef: "bench-press",
      displayName: "Bench Press",
      order: 0,
      sets: [{ prescriptionSetId: "m1s2-set-1", order: 0, targetReps: { kind: "RANGE", minReps: 8, maxReps: 12 }, targetLoad: null, restSeconds: 90, setType: "WORKING" }],
    },
  ],
};

describe("M1 Slice 2 — mobile START outbox stays owningDomain-free (real local SQLite)", () => {
  let path: string;
  let connection: TestDatabaseConnection;
  let repository: WorkoutRepository;

  beforeEach(() => {
    path = `${tmpdir()}/vostivo-m1s2-${createEntityId()}.db`;
    connection = openTestLocalDatabase(path);
    const db = connection.db;
    repository = new WorkoutRepository(() => Promise.resolve(db));
  });

  afterEach(() => {
    connection.close();
    rmSync(path, { force: true });
  });

  it("M1S2-MOBILE-001: START writes an outbox payload WITHOUT an owningDomain key, and the local session is STRENGTH", async () => {
    const outcome = await repository.startWorkoutSession(PRESCRIPTION);
    if (outcome.status !== "STARTED") throw new Error("expected STARTED");

    const rows = connection.db.all<{ command_type: string; payload_json: string }>(sql`SELECT command_type, payload_json FROM sync_outbox`);
    expect(rows.map((row) => row.command_type)).toEqual(["START_WORKOUT_SESSION_V1"]);
    const payload = JSON.parse(rows[0]!.payload_json) as Record<string, unknown>;
    expect(payload).not.toHaveProperty("owningDomain");
    expect(rows[0]!.payload_json).not.toContain("owningDomain");

    const session = connection.db.get<{ owning_domain: string }>(sql`SELECT owning_domain FROM local_workout_sessions WHERE id = ${outcome.session.id}`);
    expect(session?.owning_domain).toBe("STRENGTH");
  });

  it("M1S2-MOBILE-002: every command of a full local lifecycle (START, COMPLETE, FINISH) is owningDomain-free", async () => {
    const outcome = await repository.startWorkoutSession(PRESCRIPTION);
    if (outcome.status !== "STARTED") throw new Error("expected STARTED");
    const completed = await repository.completeSet({
      workoutSessionId: outcome.session.id,
      prescriptionExerciseId: "m1s2-ex-1",
      exerciseRef: "bench-press",
      exerciseDisplayName: "Bench Press",
      exerciseOrder: 0,
      prescriptionSetId: "m1s2-set-1",
      setOrder: 0,
      actualReps: 10,
      actualLoad: { kind: "EXTERNAL_WEIGHT", amountMilli: 60000, unit: "KG", basis: "TOTAL" },
      setType: "WORKING",
    });
    expect(completed.status).toBe("COMPLETED");
    await repository.finishWorkoutSession(outcome.session.id);

    const payloads = connection.db.all<{ command_type: string; payload_json: string }>(sql`SELECT command_type, payload_json FROM sync_outbox ORDER BY created_at ASC, rowid ASC`);
    expect(payloads.map((row) => row.command_type)).toEqual(["START_WORKOUT_SESSION_V1", "COMPLETE_SET_V1", "FINISH_WORKOUT_SESSION_V1"]);
    for (const row of payloads) expect(row.payload_json).not.toContain("owningDomain");
  });
});
