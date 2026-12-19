import type { StartWorkoutSessionCommandV1, WorkoutCommandV1 } from "@vostivo/contracts";
import { isTrainingDomain, readStrengthPrescription, validateAvailableTimeApplication } from "@vostivo/domain";
import type { WorkoutCommandDto } from "./dto/workout-command.dto.js";

/**
 * class-validator (WorkoutCommandDto) checks per-field *shape*; this
 * checks per-type *completeness* — which class-validator alone cannot
 * express ("these fields are required only when `type` is X"). Returns
 * `null` for a structurally incomplete command; the caller reports that
 * as REJECTED without ever touching the database (spec section 22/27).
 */
/**
 * ADR-0012 §6: a START that names a domain which is not enabled. The sync
 * service answers it with a per-command REJECTED (`DOMAIN_NOT_ENABLED`)
 * before mapping, so the rest of the batch is unaffected. Absent = STRENGTH.
 */
export function isDisabledDomainStart(dto: WorkoutCommandDto): boolean {
  return dto.type === "START_WORKOUT_SESSION_V1" && dto.owningDomain !== undefined && !isTrainingDomain(dto.owningDomain);
}

export function toWorkoutCommandV1(dto: WorkoutCommandDto): WorkoutCommandV1 | null {
  switch (dto.type) {
    case "START_WORKOUT_SESSION_V1": {
      if (
        dto.workoutSessionId === undefined ||
        dto.prescription === undefined ||
        dto.startedAt === undefined ||
        !isPrescriptionShapeValid(dto.prescription)
      ) {
        return null;
      }
      // ADR-0012 C4: the typed reader checks a strict subset of
      // `isPrescriptionShapeValid`, so it accepts every START accepted today;
      // the `ok` check is a defensive typed narrowing, never a new rejection.
      const prescription = readStrengthPrescription(dto.prescription);
      if (!prescription.ok) return null;
      if (dto.owningDomain !== undefined && !isTrainingDomain(dto.owningDomain)) return null; // see isDisabledDomainStart
      const start: StartWorkoutSessionCommandV1 = {
        commandId: dto.commandId,
        type: "START_WORKOUT_SESSION_V1",
        schemaVersion: 1,
        createdAt: dto.createdAt,
        workoutSessionId: dto.workoutSessionId,
        // Stored/consumed as an opaque, versioned document — see
        // docs/architecture/WORKOUT-DATA-INTEGRITY.md for why deep
        // per-field validation of the snapshot is deferred.
        prescription: prescription.value,
        startedAt: dto.startedAt,
        // Absent stays absent: an old client's START maps byte-for-byte as before.
        ...(dto.owningDomain !== undefined ? { owningDomain: dto.owningDomain } : {}),
      };
      // Available-Time Adaptation V1 Slice C: absent on an ordinary START,
      // which therefore maps exactly as before. A present-but-malformed one
      // makes the whole command malformed (REJECTED), never silently dropped.
      if (dto.availableTimeApplication === undefined) return start;
      const application = validateAvailableTimeApplication(dto.availableTimeApplication);
      return application.ok ? { ...start, availableTimeApplication: application.value } : null;
    }
    case "COMPLETE_SET_V1": {
      if (
        dto.workoutSessionId === undefined ||
        dto.performedExerciseId === undefined ||
        dto.exerciseRef === undefined ||
        dto.exerciseDisplayName === undefined ||
        dto.exerciseOrder === undefined ||
        dto.performedSetId === undefined ||
        dto.setOrder === undefined ||
        dto.actualReps === undefined ||
        dto.actualLoad === undefined ||
        dto.setType === undefined ||
        dto.revision === undefined ||
        dto.completedAt === undefined ||
        dto.sessionSeq === undefined
      ) {
        return null;
      }
      return {
        commandId: dto.commandId,
        type: "COMPLETE_SET_V1",
        schemaVersion: 1,
        createdAt: dto.createdAt,
        workoutSessionId: dto.workoutSessionId,
        performedExerciseId: dto.performedExerciseId,
        prescriptionExerciseId: dto.prescriptionExerciseId ?? null,
        exerciseRef: dto.exerciseRef,
        exerciseDisplayName: dto.exerciseDisplayName,
        exerciseOrder: dto.exerciseOrder,
        performedSetId: dto.performedSetId,
        prescriptionSetId: dto.prescriptionSetId ?? null,
        setOrder: dto.setOrder,
        actualReps: dto.actualReps,
        actualLoad: dto.actualLoad,
        setType: dto.setType,
        revision: dto.revision,
        completedAt: dto.completedAt,
        sessionSeq: dto.sessionSeq,
      };
    }
    case "REOPEN_SET_V1": {
      if (dto.performedSetId === undefined || dto.revision === undefined || dto.sessionSeq === undefined) {
        return null;
      }
      return {
        commandId: dto.commandId,
        type: "REOPEN_SET_V1",
        schemaVersion: 1,
        createdAt: dto.createdAt,
        performedSetId: dto.performedSetId,
        revision: dto.revision,
        sessionSeq: dto.sessionSeq,
      };
    }
    case "FINISH_WORKOUT_SESSION_V1": {
      if (dto.workoutSessionId === undefined || dto.completedAt === undefined || dto.finishSeq === undefined) {
        return null;
      }
      return {
        commandId: dto.commandId,
        type: "FINISH_WORKOUT_SESSION_V1",
        schemaVersion: 1,
        createdAt: dto.createdAt,
        workoutSessionId: dto.workoutSessionId,
        completedAt: dto.completedAt,
        finishSeq: dto.finishSeq,
      };
    }
  }
}

function isPrescriptionShapeValid(value: Record<string, unknown>): boolean {
  return (
    value["schemaVersion"] === 1 &&
    typeof value["prescriptionId"] === "string" &&
    typeof value["name"] === "string" &&
    Array.isArray(value["exercises"]) &&
    value["exercises"].every(isPrescribedExerciseEnvelopeValid)
  );
}

/**
 * CORE-FIX-02 (CORE-AUDIT-01 F-02): the snapshot is persisted verbatim and
 * later read as `WorkoutPrescriptionV1` (COMPLETE_SET binding, Progress,
 * progression evidence). A structurally broken exercise/set envelope used
 * to be accepted here and then crash a later command into a deterministic
 * HTTP 500 that the mobile outbox retries forever. Only the structural
 * identity envelope is checked — deliberately NOT `setType`/`restSeconds`/
 * `targetReps`/`targetLoad`, so legacy snapshots frozen before those fields
 * existed (see apps/mobile/src/workout/prescription-compat.ts) still sync.
 */
function isPrescribedExerciseEnvelopeValid(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const exerciseRef = value["exerciseRef"];
  const substitution = value["substitution"];
  return (
    typeof value["prescriptionExerciseId"] === "string" &&
    (exerciseRef === null || typeof exerciseRef === "string") &&
    typeof value["displayName"] === "string" &&
    typeof value["order"] === "number" &&
    (substitution === undefined || isRecord(substitution)) &&
    Array.isArray(value["sets"]) &&
    value["sets"].every((set) => isRecord(set) && typeof set["prescriptionSetId"] === "string" && typeof set["order"] === "number")
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
