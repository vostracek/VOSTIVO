import { afterEach, describe, expect, it } from "vitest";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createEntityId } from "@vostivo/domain";
import { requireDisposableDatabaseUrl } from "../../../../packages/test-fixtures/src/assert-disposable-test-database.js";

/**
 * ADR-0012 M1 Slice 2 — migration 0024 (`training_domain` enum,
 * `workout_sessions.owning_domain` + `programs.owning_domain`
 * NOT NULL DEFAULT 'STRENGTH', immutability trigger). Proven on throwaway
 * databases only (never vostivo_dev / vostivo_manual / QA / dogfood).
 *
 * The production enum holds only STRENGTH, so an immutability violation can
 * only be provoked with a second label: these scratch databases add a
 * test-only label (`TEST_ONLY_FOREIGN_DOMAIN`) after migrating — never a
 * production value, never in a migration, dropped with the database.
 */
const MIGRATION_DATABASE_URL = requireDisposableDatabaseUrl("MIGRATION_DATABASE_URL");
const MIGRATIONS_DIR = new URL("../../../../packages/database/drizzle/", import.meta.url).pathname;
const TARGET = "0024_";
const AFTER_TARGET = "0025_";
const FOREIGN = "TEST_ONLY_FOREIGN_DOMAIN";

interface JournalEntry {
  readonly idx: number;
  readonly tag: string;
}

function migrationsFolderBefore(root: string, exclusiveTagPrefix: string): string {
  const folder = join(root, `before-${exclusiveTagPrefix}`);
  mkdirSync(join(folder, "meta"), { recursive: true });
  const journal = JSON.parse(readFileSync(join(MIGRATIONS_DIR, "meta/_journal.json"), "utf8")) as { entries: JournalEntry[] };
  writeFileSync(join(folder, "meta/_journal.json"), JSON.stringify({ ...journal, entries: journal.entries.filter((entry) => entry.tag < exclusiveTagPrefix) }));
  for (const name of readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith(".sql") && file < exclusiveTagPrefix)) {
    copyFileSync(join(MIGRATIONS_DIR, name), join(folder, name));
  }
  return folder;
}

function sqlState(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string") return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

async function appliedMigrationCount(sql: postgres.Sql): Promise<number> {
  const [row] = (await sql`SELECT count(*)::int AS applied FROM drizzle.__drizzle_migrations`) as unknown as [{ applied: number }];
  return row.applied;
}

async function rejection(promise: Promise<unknown>): Promise<string | undefined> {
  return promise.then(
    () => undefined,
    (error: unknown) => sqlState(error),
  );
}

describe("owning_domain migration 0024 (scratch real Postgres)", () => {
  const cleanups: (() => Promise<void>)[] = [];

  afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()!();
  });

  async function scratchDatabase(label: string): Promise<{ readonly url: string; readonly sql: postgres.Sql; readonly folder: (prefix: string) => string }> {
    const name = `vostivo_owning_domain_mig_${process.pid}_${Date.now()}_${label}`;
    const admin = postgres(MIGRATION_DATABASE_URL, { max: 1 });
    await admin.unsafe(`CREATE DATABASE "${name}"`);
    const url = new URL(MIGRATION_DATABASE_URL);
    url.pathname = `/${name}`;
    const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
    const root = mkdtempSync(join(tmpdir(), "vostivo-owning-domain-mig-"));
    cleanups.push(async () => {
      await sql.end();
      await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await admin.end();
      rmSync(root, { recursive: true, force: true });
    });
    return { url: url.toString(), sql, folder: (prefix) => migrationsFolderBefore(root, prefix) };
  }

  /** One athlete with a program and two sessions (one ACTIVE, one COMPLETED with performed data). */
  async function seedHistory(sql: postgres.Sql): Promise<{ readonly sessionIds: readonly string[]; readonly programId: string }> {
    const userId = createEntityId();
    const profileId = createEntityId();
    const programId = createEntityId();
    await sql`INSERT INTO app.users (id, status) VALUES (${userId}, 'ACTIVE')`;
    await sql`INSERT INTO app.athlete_profiles (id, user_id, experience_mode, unit_system) VALUES (${profileId}, ${userId}, 'GUIDED', 'METRIC')`;
    await sql`INSERT INTO app.programs (id, athlete_profile_id, name, status) VALUES (${programId}, ${profileId}, 'Program', 'ACTIVE')`;
    const sessionIds = [createEntityId(), createEntityId()];
    await sql`INSERT INTO app.workout_sessions (id, user_id, prescription_snapshot, started_at, status) VALUES (${sessionIds[0]!}, ${userId}, '{"name":"A"}'::jsonb, now(), 'ACTIVE')`;
    await sql`INSERT INTO app.workout_sessions (id, user_id, prescription_snapshot, started_at, status, completed_at, finish_seq) VALUES (${sessionIds[1]!}, ${userId}, '{"name":"B"}'::jsonb, now(), 'COMPLETED', now(), 1)`;
    const performedExerciseId = createEntityId();
    await sql`INSERT INTO app.performed_exercises (id, workout_session_id, exercise_ref, display_name, order_index) VALUES (${performedExerciseId}, ${sessionIds[1]!}, 'bench-press', 'Bench Press', 0)`;
    await sql`INSERT INTO app.performed_sets (id, performed_exercise_id, order_index, actual_reps, load_kind, load_amount_milli, load_unit, load_basis, completion_state, completed_at, revision, set_type)
              VALUES (${createEntityId()}, ${performedExerciseId}, 0, 10, 'EXTERNAL_WEIGHT', 60000, 'KG', 'TOTAL', 'COMPLETED', now(), 1, 'WORKING')`;
    return { sessionIds, programId };
  }

  /** Every existing column of the historical rows (the new column excluded), as text. */
  async function historicalRows(sql: postgres.Sql): Promise<unknown> {
    return [
      await sql`SELECT id, user_id, prescription_snapshot::text, started_at, status, completed_at, finish_seq, created_at, updated_at FROM app.workout_sessions ORDER BY id`,
      await sql`SELECT id, athlete_profile_id, name, status, created_at, updated_at FROM app.programs ORDER BY id`,
      await sql`SELECT * FROM app.performed_exercises ORDER BY id`,
      await sql`SELECT * FROM app.performed_sets ORDER BY id`,
    ];
  }

  async function relfilenodes(sql: postgres.Sql): Promise<unknown> {
    return sql`SELECT relname, relfilenode FROM pg_class WHERE oid IN ('app.workout_sessions'::regclass, 'app.programs'::regclass) ORDER BY relname`;
  }

  it("MIG-OD-001: from the 0023 state with history, 0024 adds NOT NULL DEFAULT 'STRENGTH' to both tables, labels existing rows STRENGTH, rewrites no table and changes no historical value", async () => {
    const { sql, folder } = await scratchDatabase("from0023");
    await migrate(drizzle(sql), { migrationsFolder: folder(TARGET) });
    const { sessionIds, programId } = await seedHistory(sql);
    const before = await historicalRows(sql);
    const filesBefore = await relfilenodes(sql);
    const appliedBefore = await appliedMigrationCount(sql);

    await migrate(drizzle(sql), { migrationsFolder: folder(AFTER_TARGET) });
    await migrate(drizzle(sql), { migrationsFolder: folder(AFTER_TARGET) });

    expect(await appliedMigrationCount(sql)).toBe(appliedBefore + 1);
    expect(await historicalRows(sql)).toEqual(before);
    // Metadata-only ADD COLUMN with a constant default: same physical files, no rewrite.
    expect(await relfilenodes(sql)).toEqual(filesBefore);

    const columns = await sql<{ table_name: string; is_nullable: string; column_default: string; udt_schema: string; udt_name: string }[]>`
      SELECT table_name, is_nullable, column_default, udt_schema, udt_name FROM information_schema.columns
      WHERE table_schema = 'app' AND column_name = 'owning_domain' ORDER BY table_name`;
    expect(columns.map((c) => [c.table_name, c.is_nullable, c.column_default, `${c.udt_schema}.${c.udt_name}`])).toEqual([
      ["programs", "NO", "'STRENGTH'::app.training_domain", "app.training_domain"],
      ["workout_sessions", "NO", "'STRENGTH'::app.training_domain", "app.training_domain"],
    ]);
    const labels = await sql<{ enumlabel: string }[]>`SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'app' AND t.typname = 'training_domain' ORDER BY e.enumsortorder`;
    expect(labels.map((row) => row.enumlabel)).toEqual(["STRENGTH"]);

    const sessions = await sql<{ owning_domain: string }[]>`SELECT owning_domain FROM app.workout_sessions WHERE id IN ${sql(sessionIds)}`;
    expect(sessions.map((row) => row.owning_domain)).toEqual(["STRENGTH", "STRENGTH"]);
    const [program] = await sql`SELECT owning_domain FROM app.programs WHERE id = ${programId}`;
    expect(program?.owning_domain).toBe("STRENGTH");

    const [setting] = await sql`SELECT current_setting('lock_timeout') AS value`;
    expect(setting?.value).toBe("0"); // SET LOCAL stayed inside the migrator transaction
  });

  it("MIG-OD-002: a new row without owning_domain is STRENGTH; NULL and an unknown domain (e.g. FUNCTIONAL_FITNESS) are refused by the database", async () => {
    const { sql } = await scratchDatabase("defaults");
    await migrate(drizzle(sql), { migrationsFolder: MIGRATIONS_DIR });
    const { sessionIds } = await seedHistory(sql);
    const [user] = await sql`SELECT user_id FROM app.workout_sessions WHERE id = ${sessionIds[0]!}`;
    const userId = user!.user_id as string;

    const fresh = createEntityId();
    await sql`INSERT INTO app.workout_sessions (id, user_id, prescription_snapshot, started_at) VALUES (${fresh}, ${userId}, '{}'::jsonb, now())`;
    expect((await sql`SELECT owning_domain FROM app.workout_sessions WHERE id = ${fresh}`)[0]?.owning_domain).toBe("STRENGTH");

    expect(await rejection(sql`INSERT INTO app.workout_sessions (id, user_id, prescription_snapshot, started_at, owning_domain) VALUES (${createEntityId()}, ${userId}, '{}'::jsonb, now(), NULL)`)).toBe("23502");
    expect(await rejection(sql`INSERT INTO app.workout_sessions (id, user_id, prescription_snapshot, started_at, owning_domain) VALUES (${createEntityId()}, ${userId}, '{}'::jsonb, now(), 'FUNCTIONAL_FITNESS')`)).toBe("22P02");
    const [profile] = await sql`SELECT id FROM app.athlete_profiles LIMIT 1`;
    expect(await rejection(sql`INSERT INTO app.programs (id, athlete_profile_id, name, owning_domain) VALUES (${createEntityId()}, ${profile!.id as string}, 'X', NULL)`)).toBe("23502");
    expect(await rejection(sql`INSERT INTO app.programs (id, athlete_profile_id, name, owning_domain) VALUES (${createEntityId()}, ${profile!.id as string}, 'X', 'RUNNING')`)).toBe("22P02");
  });

  it("MIG-OD-003: owning_domain is immutable on BOTH tables (DB trigger, either direction); ordinary updates and a same-value write still work", async () => {
    const { sql } = await scratchDatabase("immutable");
    await migrate(drizzle(sql), { migrationsFolder: MIGRATIONS_DIR });
    await sql.unsafe(`ALTER TYPE app.training_domain ADD VALUE '${FOREIGN}'`);
    const { sessionIds, programId } = await seedHistory(sql);
    const [profile] = await sql`SELECT id, user_id FROM app.athlete_profiles LIMIT 1`;
    const foreignSession = createEntityId();
    const foreignProgram = createEntityId();
    await sql`INSERT INTO app.workout_sessions (id, user_id, prescription_snapshot, started_at, owning_domain) VALUES (${foreignSession}, ${profile!.user_id as string}, '{}'::jsonb, now(), ${FOREIGN})`;
    await sql`INSERT INTO app.programs (id, athlete_profile_id, name, owning_domain) VALUES (${foreignProgram}, ${profile!.id as string}, 'Other sport', ${FOREIGN})`;

    // STRENGTH -> other and other -> STRENGTH are both refused (SQLSTATE 23000), for sessions and programs.
    expect(await rejection(sql`UPDATE app.workout_sessions SET owning_domain = ${FOREIGN} WHERE id = ${sessionIds[0]!}`)).toBe("23000");
    expect(await rejection(sql`UPDATE app.workout_sessions SET owning_domain = 'STRENGTH' WHERE id = ${foreignSession}`)).toBe("23000");
    expect(await rejection(sql`UPDATE app.programs SET owning_domain = ${FOREIGN} WHERE id = ${programId}`)).toBe("23000");
    expect(await rejection(sql`UPDATE app.programs SET owning_domain = 'STRENGTH' WHERE id = ${foreignProgram}`)).toBe("23000");
    const domains = await sql`SELECT id, owning_domain FROM app.workout_sessions UNION ALL SELECT id, owning_domain FROM app.programs`;
    expect(Object.fromEntries(domains.map((row) => [row.id as string, row.owning_domain as string]))).toMatchObject({
      [sessionIds[0]!]: "STRENGTH",
      [foreignSession]: FOREIGN,
      [programId]: "STRENGTH",
      [foreignProgram]: FOREIGN,
    });

    // The normal write paths are untouched: FINISH-style session update, program rename, same-value write.
    await sql`UPDATE app.workout_sessions SET status = 'COMPLETED', completed_at = now(), finish_seq = 3, updated_at = now() WHERE id = ${sessionIds[0]!}`;
    await sql`UPDATE app.programs SET name = 'Renamed', status = 'ARCHIVED' WHERE id = ${programId}`;
    await sql`UPDATE app.workout_sessions SET owning_domain = 'STRENGTH' WHERE id = ${sessionIds[1]!}`;
    expect((await sql`SELECT status, owning_domain FROM app.workout_sessions WHERE id = ${sessionIds[0]!}`)[0]).toEqual({ status: "COMPLETED", owning_domain: "STRENGTH" });
  });

  it("MIG-OD-004: while a writer holds a lock on workout_sessions, 0024 fails within its lock_timeout and leaves nothing behind; it applies once the writer commits", async () => {
    const { url, sql, folder } = await scratchDatabase("locked");
    await migrate(drizzle(sql), { migrationsFolder: folder(TARGET) });
    await seedHistory(sql);
    const appliedBefore = await appliedMigrationCount(sql);

    const writer = postgres(url, { max: 1, onnotice: () => {} });
    const writerTx = await writer.reserve();
    cleanups.push(async () => {
      writerTx.release();
      await writer.end();
    });
    await writerTx`BEGIN`;
    await writerTx`LOCK TABLE app.workout_sessions IN ROW EXCLUSIVE MODE`; // an in-flight START/FINISH

    const startedAt = Date.now();
    const failure = await rejection(migrate(drizzle(sql), { migrationsFolder: folder(AFTER_TARGET) }));
    const waitedMs = Date.now() - startedAt;
    expect(failure).toBe("55P03");
    expect(waitedMs).toBeGreaterThanOrEqual(4_500);
    expect(waitedMs).toBeLessThan(15_000);
    expect(await appliedMigrationCount(sql)).toBe(appliedBefore);
    expect(await sql`SELECT 1 FROM pg_type WHERE typname = 'training_domain'`).toHaveLength(0);
    expect(await sql`SELECT 1 FROM information_schema.columns WHERE table_schema = 'app' AND column_name = 'owning_domain'`).toHaveLength(0);

    await writerTx`COMMIT`;
    await migrate(drizzle(sql), { migrationsFolder: folder(AFTER_TARGET) });
    expect(await appliedMigrationCount(sql)).toBe(appliedBefore + 1);
  }, 30_000);
});
