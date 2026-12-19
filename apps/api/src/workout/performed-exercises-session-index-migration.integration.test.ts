import { afterEach, describe, expect, it } from "vitest";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createEntityId } from "@vostivo/domain";
import { requireDisposableDatabaseUrl } from "../../../../packages/test-fixtures/src/assert-disposable-test-database.js";

/**
 * M1-PRE — migration 0023 adds `performed_exercises_workout_session_id_idx`
 * (per-session reads were Seq Scans over the whole table). Proven on
 * throwaway databases (never vostivo_dev / vostivo_manual / QA / dogfood):
 * from the previous schema state with existing rows, from zero in one
 * migrator transaction, and against a concurrent writer holding a lock —
 * where the migration's own `lock_timeout` must fail it cleanly (no index,
 * no migration row) instead of queueing writes behind it indefinitely.
 */
const MIGRATION_DATABASE_URL = requireDisposableDatabaseUrl("MIGRATION_DATABASE_URL");
const MIGRATIONS_DIR = new URL("../../../../packages/database/drizzle/", import.meta.url).pathname;
const TARGET = "0023_";
/** 0023 is proven in isolation: later migrations (0024+) are not part of these assertions. */
const AFTER_TARGET = "0024_";
const INDEX_NAME = "performed_exercises_workout_session_id_idx";
const INDEX_DEF = `CREATE INDEX ${INDEX_NAME} ON app.performed_exercises USING btree (workout_session_id)`;

interface JournalEntry {
  readonly idx: number;
  readonly tag: string;
}

/** A copy of the migrations folder whose journal stops just before `exclusiveTagPrefix`. */
function migrationsFolderBefore(root: string, exclusiveTagPrefix: string): string {
  const folder = join(root, `before-${exclusiveTagPrefix}`);
  mkdirSync(join(folder, "meta"), { recursive: true });
  const journal = JSON.parse(readFileSync(join(MIGRATIONS_DIR, "meta/_journal.json"), "utf8")) as {
    entries: JournalEntry[];
  };
  const entries = journal.entries.filter((entry) => entry.tag < exclusiveTagPrefix);
  writeFileSync(join(folder, "meta/_journal.json"), JSON.stringify({ ...journal, entries }));
  for (const name of readdirSync(MIGRATIONS_DIR).filter(
    (file) => file.endsWith(".sql") && file < exclusiveTagPrefix,
  )) {
    copyFileSync(join(MIGRATIONS_DIR, name), join(folder, name));
  }
  return folder;
}

/** Every constraint/column in `app` plus every index except `INDEX_NAME`. */
async function schemaFingerprintWithoutTargetIndex(sql: postgres.Sql): Promise<string> {
  const constraints = await sql`
    SELECT rel.relname AS table, con.conname AS name, pg_get_constraintdef(con.oid) AS def
    FROM pg_constraint con JOIN pg_class rel ON rel.oid = con.conrelid JOIN pg_namespace ns ON ns.oid = rel.relnamespace
    WHERE ns.nspname = 'app' ORDER BY 1, 2`;
  const indexes = await sql`
    SELECT tablename AS table, indexname AS name, indexdef AS def FROM pg_indexes
    WHERE schemaname = 'app' AND indexname <> ${INDEX_NAME} ORDER BY 1, 2`;
  const columns = await sql`
    SELECT table_name AS table, column_name AS name, data_type || ':' || is_nullable AS def FROM information_schema.columns
    WHERE table_schema = 'app' ORDER BY 1, 2`;
  return JSON.stringify([constraints, indexes, columns]);
}

async function appliedMigrationCount(sql: postgres.Sql): Promise<number> {
  const [row] =
    (await sql`SELECT count(*)::int AS applied FROM drizzle.__drizzle_migrations`) as unknown as [
      { applied: number },
    ];
  return row.applied;
}

/** The target index's definition, or undefined; also asserts Postgres considers it valid and ready. */
async function targetIndex(sql: postgres.Sql): Promise<string | undefined> {
  const [row] = await sql`
    SELECT i.indexdef AS def, x.indisvalid AS valid, x.indisready AS ready
    FROM pg_indexes i JOIN pg_class c ON c.relname = i.indexname JOIN pg_index x ON x.indexrelid = c.oid
    WHERE i.schemaname = 'app' AND i.indexname = ${INDEX_NAME}`;
  if (row === undefined) return undefined;
  expect([row.valid, row.ready]).toEqual([true, true]);
  return row.def as string;
}

/** Walks an error's `cause` chain for a Postgres SQLSTATE (drizzle wraps driver errors). */
function sqlState(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string") return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

describe("performed_exercises(workout_session_id) index migration 0023 (scratch real Postgres)", () => {
  const cleanups: (() => Promise<void>)[] = [];

  afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()!();
  });

  async function scratchDatabase(
    label: string,
  ): Promise<{
    readonly url: string;
    readonly sql: postgres.Sql;
    readonly folder: (exclusiveTagPrefix: string) => string;
  }> {
    const name = `vostivo_pe_idx_mig_${process.pid}_${Date.now()}_${label}`;
    const admin = postgres(MIGRATION_DATABASE_URL, { max: 1 });
    await admin.unsafe(`CREATE DATABASE "${name}"`);
    const url = new URL(MIGRATION_DATABASE_URL);
    url.pathname = `/${name}`;
    const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
    const root = mkdtempSync(join(tmpdir(), "vostivo-pe-idx-mig-"));
    cleanups.push(async () => {
      await sql.end();
      await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await admin.end();
      rmSync(root, { recursive: true, force: true });
    });
    return {
      url: url.toString(),
      sql,
      folder: (exclusiveTagPrefix) => migrationsFolderBefore(root, exclusiveTagPrefix),
    };
  }

  /** One athlete, two sessions, exercises and sets — real rows the index must cover without changing. */
  async function seedWorkoutHistory(sql: postgres.Sql): Promise<string> {
    const userId = createEntityId();
    await sql`INSERT INTO app.users (id, status) VALUES (${userId}, 'ACTIVE')`;
    let lastSession = "";
    for (let s = 0; s < 2; s += 1) {
      const sessionId = createEntityId();
      lastSession = sessionId;
      await sql`INSERT INTO app.workout_sessions (id, user_id, prescription_snapshot, started_at, status) VALUES (${sessionId}, ${userId}, '{}'::jsonb, now(), 'COMPLETED')`;
      for (let e = 0; e < 2; e += 1) {
        const performedExerciseId = createEntityId();
        await sql`INSERT INTO app.performed_exercises (id, workout_session_id, exercise_ref, display_name, order_index) VALUES (${performedExerciseId}, ${sessionId}, 'bench-press', 'Bench Press', ${e})`;
        await sql`INSERT INTO app.performed_sets (id, performed_exercise_id, order_index, actual_reps, load_kind, load_amount_milli, load_unit, load_basis, completion_state, completed_at, revision, set_type)
                  VALUES (${createEntityId()}, ${performedExerciseId}, 0, 10, 'EXTERNAL_WEIGHT', 60000, 'KG', 'TOTAL', 'COMPLETED', now(), 1, 'WORKING')`;
      }
    }
    return lastSession;
  }

  async function workoutData(sql: postgres.Sql): Promise<unknown> {
    return [
      await sql`SELECT * FROM app.workout_sessions ORDER BY id`,
      await sql`SELECT * FROM app.performed_exercises ORDER BY id`,
      await sql`SELECT * FROM app.performed_sets ORDER BY id`,
    ];
  }

  it("MIG-PE-IDX-001: from the 0022 state with existing rows, 0023 adds exactly the session index (valid, usable), is repeat-safe and changes no data or other schema", async () => {
    const { sql, folder } = await scratchDatabase("from0022");
    await migrate(drizzle(sql), { migrationsFolder: folder(TARGET) });
    expect(await targetIndex(sql)).toBeUndefined();

    const sessionId = await seedWorkoutHistory(sql);
    const dataBefore = await workoutData(sql);
    const schemaBefore = await schemaFingerprintWithoutTargetIndex(sql);
    const appliedBefore = await appliedMigrationCount(sql);

    await migrate(drizzle(sql), { migrationsFolder: folder(AFTER_TARGET) });
    await migrate(drizzle(sql), { migrationsFolder: folder(AFTER_TARGET) });

    expect(await targetIndex(sql)).toBe(INDEX_DEF);
    expect(await appliedMigrationCount(sql)).toBe(appliedBefore + 1);
    expect(await workoutData(sql)).toEqual(dataBefore);
    expect(await schemaFingerprintWithoutTargetIndex(sql)).toBe(schemaBefore);

    // The planner can serve the per-session filter from the new index (seq scan
    // disabled only so a 4-row table does not make the choice trivially "Seq Scan").
    const plan = await sql.begin(async (tx) => {
      await tx`SET LOCAL enable_seqscan = off`;
      return tx`EXPLAIN (COSTS OFF) SELECT id FROM app.performed_exercises WHERE workout_session_id = ${sessionId}`;
    });
    expect(plan.map((row) => row["QUERY PLAN"] as string).join("\n")).toContain(INDEX_NAME);

    // SET LOCAL stayed inside the migrator transaction — the session default is untouched.
    const [setting] = await sql`SELECT current_setting('lock_timeout') AS value`;
    expect(setting?.value).toBe("0");
  });

  it("MIG-PE-IDX-002: a fresh database migrated from zero in ONE migrator transaction ends with the index (SET LOCAL is valid mid-batch)", async () => {
    const { sql } = await scratchDatabase("fromzero");
    await migrate(drizzle(sql), { migrationsFolder: MIGRATIONS_DIR });
    expect(await targetIndex(sql)).toBe(INDEX_DEF);
    const journal = JSON.parse(
      readFileSync(join(MIGRATIONS_DIR, "meta/_journal.json"), "utf8"),
    ) as { entries: JournalEntry[] };
    expect(await appliedMigrationCount(sql)).toBe(journal.entries.length);
  });

  it("MIG-PE-IDX-003: while a concurrent writer holds a conflicting lock, 0023 fails within its lock_timeout and leaves no index and no migration row; it applies once the writer commits", async () => {
    const { url, sql, folder } = await scratchDatabase("locked");
    await migrate(drizzle(sql), { migrationsFolder: folder(TARGET) });
    await seedWorkoutHistory(sql);
    const appliedBefore = await appliedMigrationCount(sql);

    // An in-flight set write: ROW EXCLUSIVE on performed_exercises (what an
    // INSERT takes) conflicts with CREATE INDEX's SHARE lock.
    const writer = postgres(url, { max: 1, onnotice: () => {} });
    const writerTx = await writer.reserve();
    cleanups.push(async () => {
      writerTx.release();
      await writer.end();
    });
    await writerTx`BEGIN`;
    await writerTx`LOCK TABLE app.performed_exercises IN ROW EXCLUSIVE MODE`;

    const startedAt = Date.now();
    const failure = await migrate(drizzle(sql), { migrationsFolder: folder(AFTER_TARGET) }).then(
      () => undefined,
      (error: unknown) => error,
    );
    const waitedMs = Date.now() - startedAt;

    expect(failure).toBeDefined();
    expect(sqlState(failure)).toBe("55P03"); // lock_not_available
    expect(waitedMs).toBeGreaterThanOrEqual(4_500);
    expect(waitedMs).toBeLessThan(15_000);
    expect(await targetIndex(sql)).toBeUndefined();
    expect(await appliedMigrationCount(sql)).toBe(appliedBefore);

    await writerTx`COMMIT`;
    await migrate(drizzle(sql), { migrationsFolder: folder(AFTER_TARGET) });
    expect(await targetIndex(sql)).toBe(INDEX_DEF);
    expect(await appliedMigrationCount(sql)).toBe(appliedBefore + 1);
  }, 30_000);
});
