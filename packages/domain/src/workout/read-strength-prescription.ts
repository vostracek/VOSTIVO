import { err, ok, type Result } from "../result.js";
import type { WorkoutPrescriptionV1 } from "./prescription.js";

/**
 * ADR-0012 §4 / C1 / C4 — the single typed read boundary for a stored
 * Strength prescription snapshot (`WorkoutPrescriptionV1`), replacing the
 * unchecked `as WorkoutPrescriptionV1` casts at every production read site.
 *
 * What it checks (C4: "accept every historical snapshot accepted today"):
 * exactly the structural envelope whose dereference would already throw a
 * `TypeError` in today's readers — the document is an object, `exercises`
 * is an array of objects, and every exercise's `sets` is an array of
 * objects. Leaf fields (`prescriptionId`, `name`, `prescriptionExerciseId`,
 * `setType`, loads, reps, …) are deliberately NOT validated here: today's
 * readers tolerate them being absent, and the START write boundary already
 * validates them (`isPrescriptionShapeValid`, CORE-FIX-02). Validating them
 * here could reject snapshots that read fine today.
 *
 * It never copies, normalizes or rewrites the snapshot: on success it
 * returns the SAME object, so every server read keeps byte-identical
 * behaviour (no `setType` default is applied — that stays a mobile-only
 * read-time patch in `apps/mobile/src/workout/prescription-compat.ts`,
 * because the server's Progress counts sets by `setType`).
 *
 * Errors are typed and carry only a structural path — never snapshot
 * content, so they are safe to log.
 */
export type StrengthPrescriptionReadErrorKind = "NOT_AN_OBJECT" | "MISSING_FIELD" | "INVALID_FIELD";

export interface StrengthPrescriptionReadError {
  readonly kind: StrengthPrescriptionReadErrorKind;
  /** Structural location, e.g. `exercises[2].sets[0]`; `$` = the document itself. */
  readonly path: string;
}

export function readStrengthPrescription(
  value: unknown,
): Result<WorkoutPrescriptionV1, StrengthPrescriptionReadError> {
  const error = findEnvelopeError(value);
  return error === null ? ok(trustCheckedEnvelope(value)) : err(error);
}

/**
 * Thrown by `requireStrengthPrescription` for call sites whose current
 * contract is "an unreadable snapshot fails the operation" (Progress reads:
 * HTTP 500 via the error envelope; progression anchor: the job fails and is
 * retried). The message contains only the error kind and path.
 */
export class StrengthPrescriptionReadFailure extends Error {
  constructor(readonly readError: StrengthPrescriptionReadError) {
    super(`Unreadable Strength prescription snapshot: ${readError.kind} at ${readError.path}`);
    this.name = "StrengthPrescriptionReadFailure";
  }
}

export function requireStrengthPrescription(value: unknown): WorkoutPrescriptionV1 {
  const result = readStrengthPrescription(value);
  if (!result.ok) throw new StrengthPrescriptionReadFailure(result.error);
  return result.value;
}

function findEnvelopeError(value: unknown): StrengthPrescriptionReadError | null {
  if (!isRecord(value)) return { kind: "NOT_AN_OBJECT", path: "$" };
  const exercises = value["exercises"];
  if (exercises === undefined) return { kind: "MISSING_FIELD", path: "exercises" };
  if (!Array.isArray(exercises)) return { kind: "INVALID_FIELD", path: "exercises" };
  for (const [exerciseIndex, exercise] of exercises.entries()) {
    const exercisePath = `exercises[${exerciseIndex}]`;
    if (!isRecord(exercise)) return { kind: "INVALID_FIELD", path: exercisePath };
    const sets = exercise["sets"];
    if (sets === undefined) return { kind: "MISSING_FIELD", path: `${exercisePath}.sets` };
    if (!Array.isArray(sets)) return { kind: "INVALID_FIELD", path: `${exercisePath}.sets` };
    for (const [setIndex, set] of sets.entries()) {
      if (!isRecord(set))
        return { kind: "INVALID_FIELD", path: `${exercisePath}.sets[${setIndex}]` };
    }
  }
  return null;
}

/**
 * The one audited narrowing point: only ever called after
 * `findEnvelopeError` returned null. Production code elsewhere must not
 * cast to `WorkoutPrescriptionV1` (guarded by
 * `read-strength-prescription.guard.test.ts`).
 */
function trustCheckedEnvelope(value: unknown): WorkoutPrescriptionV1 {
  return value as WorkoutPrescriptionV1;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
