import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { PgBoss } from "pg-boss";
import { athleteProfiles, createDatabaseClient, progressionDecisions, users, type Database } from "@vostivo/database";
import { createEntityId } from "@vostivo/domain";
import { ensureProgressionApplicationDispatchQueues } from "@vostivo/progression-application";
import { processProgressionEvaluateSessionJob } from "./progression-evaluate-session.job.js";
import { requireDisposableDatabaseUrl } from "../../../packages/test-fixtures/src/assert-disposable-test-database.js";

/**
 * ADR-0012 §5.2 — the worker checks the session's domain ITSELF, independent
 * of the enqueue guard in the API: a job for a non-Strength session (e.g.
 * enqueued by an older API build, or a forged/replayed job) is a final
 * NOT_STRENGTH_DOMAIN skip — completes, never throws (so never retried),
 * never creates a decision.
 *
 * The production enum holds only STRENGTH, so this runs in its OWN scratch
 * database (created and dropped here, fully migrated) given one test-only
 * label, `TEST_ONLY_FOREIGN_DOMAIN` — never a production value. Fixture rows
 * are direct inserts; apps/worker never imports apps/api.
 */
const MIGRATION_DATABASE_URL = requireDisposableDatabaseUrl("MIGRATION_DATABASE_URL");
const MIGRATIONS_DIR = new URL("../../../packages/database/drizzle/", import.meta.url).pathname;
const FOREIGN = "TEST_ONLY_FOREIGN_DOMAIN";

describe("processProgressionEvaluateSessionJob — domain routing (scratch real Postgres, test-only enum label)", () => {
  const scratchName = `vostivo_worker_domain_${process.pid}_${Date.now()}`;
  let admin: Database;
  let db: Database;
  let boss: PgBoss;

  beforeAll(async () => {
    admin = createDatabaseClient(MIGRATION_DATABASE_URL);
    await admin.execute(sql.raw(`CREATE DATABASE "${scratchName}"`));
    const url = new URL(MIGRATION_DATABASE_URL);
    url.pathname = `/${scratchName}`;
    db = createDatabaseClient(url.toString());
    await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
    await db.execute(sql.raw(`ALTER TYPE app.training_domain ADD VALUE '${FOREIGN}'`));
    boss = new PgBoss({ connectionString: url.toString(), migrate: true, supervise: false, schedule: false });
    await boss.start();
    await ensureProgressionApplicationDispatchQueues(boss);
  }, 60_000);

  afterAll(async () => {
    await boss?.stop();
    await (db as unknown as { $client: { end: () => Promise<void> } } | undefined)?.$client.end();
    await admin?.execute(sql.raw(`DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`));
    await (admin as unknown as { $client: { end: () => Promise<void> } } | undefined)?.$client.end();
  });

  /** A COMPLETED session with three top-of-range Bench sets (an INCREASE_LOAD candidate if it were Strength). */
  async function completedSession(domain: "STRENGTH" | typeof FOREIGN): Promise<{ readonly userId: string; readonly sessionId: string }> {
    const userId = createEntityId();
    await db.insert(users).values({ id: userId, status: "ACTIVE" });
    await db.insert(athleteProfiles).values({ id: createEntityId(), userId, experienceMode: "ADAPTIVE", unitSystem: "METRIC" });
    const sessionId = createEntityId();
    const snapshot = {
      schemaVersion: 1,
      prescriptionId: "worker-domain",
      name: "Day",
      exercises: [
        {
          prescriptionExerciseId: "ex-1",
          exerciseRef: "bench-press",
          displayName: "Bench Press",
          order: 0,
          sets: [0, 1, 2].map((order) => ({ prescriptionSetId: `set-${order}`, order, targetReps: { kind: "RANGE", minReps: 8, maxReps: 12 }, targetLoad: { kind: "EXTERNAL_WEIGHT", amountMilli: 60000, unit: "KG", basis: "TOTAL" }, restSeconds: null, setType: "WORKING" })),
        },
      ],
    };
    await db.execute(sql`INSERT INTO app.workout_sessions (id, user_id, prescription_snapshot, started_at, status, completed_at, finish_seq, owning_domain)
                         VALUES (${sessionId}, ${userId}, ${JSON.stringify(snapshot)}::jsonb, now(), 'COMPLETED', now(), 3, ${domain}::app.training_domain)`);
    const exerciseId = createEntityId();
    await db.execute(sql`INSERT INTO app.performed_exercises (id, workout_session_id, prescription_exercise_id, exercise_ref, display_name, order_index) VALUES (${exerciseId}, ${sessionId}, 'ex-1', 'bench-press', 'Bench Press', 0)`);
    for (const order of [0, 1, 2]) {
      await db.execute(sql`INSERT INTO app.performed_sets (id, performed_exercise_id, prescription_set_id, order_index, actual_reps, load_kind, load_amount_milli, load_unit, load_basis, completion_state, completed_at, revision, set_type)
                           VALUES (${createEntityId()}, ${exerciseId}, ${`set-${order}`}, ${order}, 12, 'EXTERNAL_WEIGHT', 60000, 'KG', 'TOTAL', 'COMPLETED', now(), 1, 'WORKING')`);
    }
    return { userId, sessionId };
  }

  it("M1S2-WORKER-001: a job for another domain's COMPLETED session is a final NOT_STRENGTH_DOMAIN skip — no throw, no decision, idempotent", async () => {
    const { sessionId } = await completedSession(FOREIGN);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const result = await processProgressionEvaluateSessionJob(db, boss, { workoutSessionId: sessionId, triggerCommandId: "trigger-foreign" });
      expect(result).toEqual({ workoutSessionId: sessionId, evaluated: 0, skipped: 0, notStrengthDomain: true });
    }
    expect(await db.select().from(progressionDecisions).where(eq(progressionDecisions.sourceWorkoutSessionId, sessionId))).toEqual([]);
  });

  it("M1S2-WORKER-002: the identical Strength session in the same database still evaluates and persists its decision (routing, not a blanket skip)", async () => {
    const { sessionId } = await completedSession("STRENGTH");
    const result = await processProgressionEvaluateSessionJob(db, boss, { workoutSessionId: sessionId, triggerCommandId: "trigger-strength" });
    expect(result).toEqual({ workoutSessionId: sessionId, evaluated: 1, skipped: 0 });
    const decisions = await db.select().from(progressionDecisions).where(eq(progressionDecisions.sourceWorkoutSessionId, sessionId));
    expect(decisions).toHaveLength(1);
  });
});
