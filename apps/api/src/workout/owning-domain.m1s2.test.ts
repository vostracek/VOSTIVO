import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { TRAINING_DOMAINS } from "@vostivo/domain";
import { STRENGTH_DOMAIN, TRAINING_DOMAIN_VALUES } from "@vostivo/database";
import type { WorkoutCommandDto } from "./dto/workout-command.dto.js";
import { isDisabledDomainStart, toWorkoutCommandV1 } from "./workout-command-mapping.js";

/** ADR-0012 M1 Slice 2 — pure guards around owningDomain (no database). */
const REPO_ROOT = new URL("../../../../", import.meta.url).pathname;

function startDto(overrides: Partial<WorkoutCommandDto> = {}): WorkoutCommandDto {
  return Object.assign(
    {
      commandId: "00000000-0000-7000-8000-000000000900",
      type: "START_WORKOUT_SESSION_V1",
      schemaVersion: 1,
      createdAt: "2026-12-19T10:00:00.000Z",
      workoutSessionId: "00000000-0000-7000-8000-000000000901",
      prescription: { schemaVersion: 1, prescriptionId: "p", name: "Upper", exercises: [] },
      startedAt: "2026-12-19T10:00:00.000Z",
    } as WorkoutCommandDto,
    overrides,
  );
}

function productionSources(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (name === "node_modules" || name === "dist" || name === "drizzle") return [];
    if (statSync(path).isDirectory()) return productionSources(path);
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

describe("owningDomain — M1 Slice 2 guards", () => {
  it("M1S2-UNIT-001: the database enum equals the domain's TrainingDomain list (STRENGTH only in M1) — one source cannot drift from the other", () => {
    expect([...TRAINING_DOMAIN_VALUES]).toEqual([...TRAINING_DOMAINS]);
    expect([...TRAINING_DOMAIN_VALUES]).toEqual(["STRENGTH"]);
    expect(STRENGTH_DOMAIN).toBe("STRENGTH");
  });

  it("M1S2-UNIT-002: a legacy START (no owningDomain) maps with no owningDomain key — the server default decides", () => {
    const command = toWorkoutCommandV1(startDto());
    expect(command).not.toBeNull();
    expect(command && "owningDomain" in command).toBe(false);
    expect(isDisabledDomainStart(startDto())).toBe(false);
  });

  it("M1S2-UNIT-003: START with owningDomain STRENGTH is carried through", () => {
    expect(toWorkoutCommandV1(startDto({ owningDomain: "STRENGTH" }))).toMatchObject({ owningDomain: "STRENGTH" });
    expect(isDisabledDomainStart(startDto({ owningDomain: "STRENGTH" }))).toBe(false);
  });

  it.each(["FUNCTIONAL_FITNESS", "RUNNING", "strength", ""])("M1S2-UNIT-004: START with a disabled/unknown domain %j is flagged and never mapped", (domain) => {
    expect(isDisabledDomainStart(startDto({ owningDomain: domain }))).toBe(true);
    expect(toWorkoutCommandV1(startDto({ owningDomain: domain }))).toBeNull();
  });

  it("M1S2-UNIT-005: owningDomain on a non-START command is never treated as a domain START", () => {
    const finish = { commandId: "c", type: "FINISH_WORKOUT_SESSION_V1", schemaVersion: 1, owningDomain: "FUNCTIONAL_FITNESS" } as unknown as WorkoutCommandDto;
    expect(isDisabledDomainStart(finish)).toBe(false);
  });

  it("M1S2-UNIT-006: no production code ever UPDATEs owning_domain (ADR-0012 R1 application rule; the DB trigger is the second layer)", () => {
    const offenders: string[] = [];
    for (const root of ["apps/api/src", "apps/worker/src", "packages/progression-application/src", "packages/database/src"]) {
      for (const file of productionSources(join(REPO_ROOT, root))) {
        const text = readFileSync(file, "utf8");
        // .set({ ... owningDomain ... }) in Drizzle, or raw SQL SET owning_domain.
        if (/\.set\(\{[^}]*\bowningDomain\b/s.test(text) || /\bSET\s+[^;]*\bowning_domain\s*=/i.test(text)) offenders.push(file.slice(REPO_ROOT.length));
      }
    }
    expect(offenders).toEqual([]);
  });
});
