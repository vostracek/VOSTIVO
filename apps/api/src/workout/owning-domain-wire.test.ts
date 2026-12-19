import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import type { SyncWorkoutCommandsResponse } from "@vostivo/contracts";
import { ProgressionEvaluationService, WorkoutHistoryService } from "@vostivo/progression-application";
import { WorkoutModule } from "./workout.module.js";
import { WorkoutSyncService } from "./workout-sync.service.js";
import { AUTH_TOKEN_VERIFIER, type AuthTokenVerifier } from "../auth/token-verifier.js";
import { IdentityResolverService } from "../auth/identity-resolver.service.js";
import type { ResolvedIdentity } from "../auth/identity-resolution.js";

/**
 * ADR-0012 R4 / M1 Slice 2 — wire compatibility of `owningDomain` through the
 * real ValidationPipe (same options as main.ts: whitelist +
 * forbidNonWhitelisted). An old client that never sends the field, and a
 * client that sends an unknown/disabled domain, both reach the service, so
 * the decision is per command (the service), never a whole-batch 400.
 */
const OWNER = "11111111-1111-7111-8111-111111111111";

const IDENTITY: ResolvedIdentity = {
  userId: OWNER,
  userStatus: "ACTIVE",
  athleteProfileId: "22222222-2222-7222-8222-222222222222",
  experienceMode: "GUIDED",
  unitSystem: "METRIC",
};

class FakeVerifier implements AuthTokenVerifier {
  verify() {
    return Promise.resolve({ subject: "sub-synthetic", issuer: "test-issuer", audience: "authenticated" });
  }
}

class FakeIdentityResolver {
  resolve(): Promise<ResolvedIdentity> {
    return Promise.resolve(IDENTITY);
  }
}

class RecordingSyncService {
  batches: Record<string, unknown>[][] = [];

  syncCommands(_userId: string, request: { commands: Record<string, unknown>[] }): Promise<SyncWorkoutCommandsResponse> {
    this.batches.push(request.commands);
    return Promise.resolve({ acknowledgements: [] });
  }
}

/** Byte-for-byte what the M1 mobile outbox sends: no owningDomain key. */
function legacyStart(suffix: string): Record<string, unknown> {
  return {
    commandId: `0190a000-0000-7000-8000-0000000000${suffix}`,
    type: "START_WORKOUT_SESSION_V1",
    schemaVersion: 1,
    createdAt: "2026-01-01T10:00:00.000Z",
    workoutSessionId: `0190a000-0000-7000-8000-0000000001${suffix}`,
    startedAt: "2026-01-01T10:00:00.000Z",
    prescription: {
      schemaVersion: 1,
      prescriptionId: "wire-unplanned",
      name: "Push",
      exercises: [
        {
          prescriptionExerciseId: "ex-1",
          exerciseRef: "bench-press",
          displayName: "Bench Press",
          order: 0,
          sets: [{ prescriptionSetId: "set-1", order: 0, targetReps: { kind: "EXACT", reps: 10 }, targetLoad: null, restSeconds: null, setType: "WORKING" }],
        },
      ],
    },
  };
}

describe("POST /sync/workout-commands — owningDomain wire compatibility (ADR-0012 R4)", () => {
  let app: NestFastifyApplication;
  let service: RecordingSyncService;

  beforeAll(async () => {
    service = new RecordingSyncService();
    const moduleRef = await Test.createTestingModule({ imports: [WorkoutModule] })
      .overrideProvider(AUTH_TOKEN_VERIFIER)
      .useClass(FakeVerifier)
      .overrideProvider(IdentityResolverService)
      .useClass(FakeIdentityResolver)
      .overrideProvider(WorkoutSyncService)
      .useValue(service)
      .overrideProvider(WorkoutHistoryService)
      .useValue({})
      .overrideProvider(ProgressionEvaluationService)
      .useValue({})
      .compile();

    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app.close();
  });

  async function post(commands: readonly Record<string, unknown>[]): Promise<number> {
    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({ method: "POST", url: "/sync/workout-commands", payload: { ownerUserId: OWNER, commands }, headers: { authorization: "Bearer synthetic" } });
    return response.statusCode;
  }

  it("M1S2-WIRE-001: an old client's START (no owningDomain) passes validation unchanged — no owningDomain is invented on the wire", async () => {
    const before = service.batches.length;
    expect(await post([legacyStart("01")])).toBeLessThan(300);
    expect(service.batches).toHaveLength(before + 1);
    expect(service.batches.at(-1)![0]?.owningDomain).toBeUndefined(); // the mapping only forwards a defined value
  });

  it.each(["STRENGTH", "FUNCTIONAL_FITNESS", "TEST_UNKNOWN_DOMAIN"])(
    "M1S2-WIRE-002: START with owningDomain %s beside a valid command reaches the service (the domain is decided per command, never a batch 400)",
    async (domain) => {
      const before = service.batches.length;
      expect(await post([legacyStart("01"), { ...legacyStart("02"), owningDomain: domain }])).toBeLessThan(300);
      expect(service.batches).toHaveLength(before + 1);
      expect(service.batches.at(-1)![1]).toMatchObject({ owningDomain: domain });
    },
  );

  it("M1S2-WIRE-003: a structurally invalid owningDomain (not a string / over 64 chars) is still a DTO error, like any malformed field", async () => {
    const before = service.batches.length;
    expect(await post([{ ...legacyStart("01"), owningDomain: 7 }])).toBe(400);
    expect(await post([{ ...legacyStart("01"), owningDomain: "X".repeat(65) }])).toBe(400);
    expect(service.batches).toHaveLength(before);
  });
});
