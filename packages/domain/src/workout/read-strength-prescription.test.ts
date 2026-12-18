import { describe, expect, it } from "vitest";
import {
  readStrengthPrescription,
  requireStrengthPrescription,
  StrengthPrescriptionReadFailure,
  type StrengthPrescriptionReadError,
} from "./read-strength-prescription.js";

function validSnapshot(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    prescriptionId: "presc-1",
    name: "Upper Body A",
    exercises: [
      {
        prescriptionExerciseId: "ex-1",
        exerciseRef: "bench-press",
        displayName: "Bench Press",
        order: 0,
        sets: [
          {
            prescriptionSetId: "set-1",
            order: 0,
            targetReps: { kind: "RANGE", minReps: 8, maxReps: 12 },
            targetLoad: null,
            restSeconds: 90,
            setType: "WARM_UP",
          },
          {
            prescriptionSetId: "set-2",
            order: 1,
            targetReps: { kind: "EXACT", reps: 10 },
            targetLoad: null,
            restSeconds: 120,
            setType: "WORKING",
          },
        ],
      },
    ],
  };
}

function errorOf(value: unknown): StrengthPrescriptionReadError {
  const result = readStrengthPrescription(value);
  if (result.ok) throw new Error("expected a read error");
  return result.error;
}

describe("readStrengthPrescription — ADR-0012 C4 typed snapshot reader", () => {
  it("M1S1-READ-001: a valid snapshot is returned as the SAME object (no copy, no rewrite)", () => {
    const snapshot = validSnapshot();
    const result = readStrengthPrescription(snapshot);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBe(snapshot);
  });

  it("M1S1-READ-002: a historical snapshot without setType is accepted and NOT defaulted (server reads stay byte-identical)", () => {
    const snapshot = validSnapshot();
    const sets = (snapshot["exercises"] as { sets: Record<string, unknown>[] }[])[0]!.sets;
    for (const set of sets) delete set["setType"];
    const result = readStrengthPrescription(snapshot);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(snapshot);
      expect("setType" in (result.value.exercises[0]!.sets[0] as object)).toBe(false);
    }
  });

  it("M1S1-READ-003: missing leaf fields (prescriptionId, name, ids, loads) are tolerated exactly as today's readers tolerate them", () => {
    const result = readStrengthPrescription({ exercises: [{ sets: [{}] }] });
    expect(result.ok).toBe(true);
  });

  it("M1S1-READ-004: unknown fields are kept untouched", () => {
    const snapshot = { ...validSnapshot(), futureField: { nested: true } };
    const result = readStrengthPrescription(snapshot);
    expect(result.ok && (result.value as unknown as { futureField: unknown }).futureField).toEqual({
      nested: true,
    });
  });

  it("M1S1-READ-005: an empty exercise list is valid (START accepts it today)", () => {
    expect(readStrengthPrescription({ ...validSnapshot(), exercises: [] }).ok).toBe(true);
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["an array", []],
    ["a number", 42],
    ["a string", '{"exercises":[]}'],
    ["a boolean", true],
  ])("M1S1-READ-006: %s is NOT_AN_OBJECT", (_label, value) => {
    expect(errorOf(value)).toEqual({ kind: "NOT_AN_OBJECT", path: "$" });
  });

  it("M1S1-READ-007: missing exercises is MISSING_FIELD", () => {
    const snapshot = validSnapshot();
    delete snapshot["exercises"];
    expect(errorOf(snapshot)).toEqual({ kind: "MISSING_FIELD", path: "exercises" });
  });

  it.each([
    ["null", null],
    ["an object", {}],
    ["a string", "bench"],
  ])("M1S1-READ-008: exercises as %s is INVALID_FIELD", (_label, exercises) => {
    expect(errorOf({ ...validSnapshot(), exercises })).toEqual({
      kind: "INVALID_FIELD",
      path: "exercises",
    });
  });

  it("M1S1-READ-009: a non-object exercise is INVALID_FIELD with its index", () => {
    const snapshot = validSnapshot();
    (snapshot["exercises"] as unknown[]).push(null);
    expect(errorOf(snapshot)).toEqual({ kind: "INVALID_FIELD", path: "exercises[1]" });
  });

  it("M1S1-READ-010: missing sets is MISSING_FIELD, non-array sets is INVALID_FIELD", () => {
    expect(errorOf({ exercises: [{ prescriptionExerciseId: "ex-1" }] })).toEqual({
      kind: "MISSING_FIELD",
      path: "exercises[0].sets",
    });
    expect(errorOf({ exercises: [{ sets: "3x10" }] })).toEqual({
      kind: "INVALID_FIELD",
      path: "exercises[0].sets",
    });
    expect(errorOf({ exercises: [{ sets: null }] })).toEqual({
      kind: "INVALID_FIELD",
      path: "exercises[0].sets",
    });
  });

  it("M1S1-READ-011: a non-object set is INVALID_FIELD with its path", () => {
    expect(errorOf({ exercises: [{ sets: [{}] }, { sets: [{}, 5] }] })).toEqual({
      kind: "INVALID_FIELD",
      path: "exercises[1].sets[1]",
    });
  });

  it("M1S1-READ-012: requireStrengthPrescription returns the value or throws a typed failure", () => {
    const snapshot = validSnapshot();
    expect(requireStrengthPrescription(snapshot)).toBe(snapshot);
    expect(() => requireStrengthPrescription(null)).toThrow(StrengthPrescriptionReadFailure);
  });

  it("M1S1-READ-013: the failure message carries only kind and path, never snapshot content", () => {
    const secretish = "athlete-private-note-should-never-be-logged";
    try {
      requireStrengthPrescription({
        name: secretish,
        exercises: [{ displayName: secretish, sets: [secretish] }],
      });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(StrengthPrescriptionReadFailure);
      const failure = error as StrengthPrescriptionReadFailure;
      expect(failure.message).toBe(
        "Unreadable Strength prescription snapshot: INVALID_FIELD at exercises[0].sets[0]",
      );
      expect(failure.message).not.toContain(secretish);
      expect(failure.readError).toEqual({ kind: "INVALID_FIELD", path: "exercises[0].sets[0]" });
    }
  });
});

/**
 * Synthetic parity: a deterministic generator of snapshot shapes that occur
 * in real history (with/without setType, substitutions, null loads/reps/
 * rest, empty exercises, extra fields). Every one must be accepted and
 * returned as the same object; every structural corruption must be
 * rejected with a stable kind and path.
 */
function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function syntheticSnapshot(random: () => number, index: number): Record<string, unknown> {
  const exerciseCount = Math.floor(random() * 6);
  const legacy = random() < 0.3;
  return {
    schemaVersion: 1,
    prescriptionId: `presc-${index}`,
    name: `Workout ${index}`,
    ...(random() < 0.2 ? { extra: { index } } : {}),
    exercises: Array.from({ length: exerciseCount }, (_, e) => ({
      prescriptionExerciseId: `ex-${index}-${e}`,
      exerciseRef: random() < 0.15 ? null : `exercise-${e}`,
      displayName: `Exercise ${e}`,
      order: e,
      ...(random() < 0.1
        ? {
            substitution: {
              kind: "TEMPORARY_EQUIPMENT",
              reasonCode: "TEMPORARY_EQUIPMENT_UNAVAILABLE",
              authoredExerciseRef: "bench-press",
              authoredDisplayName: "Bench Press",
              equipmentApplicationId: "app-1",
              policyVersion: "equipment-adaptation/v1",
              catalogVersion: "v1",
            },
          }
        : {}),
      sets: Array.from({ length: Math.floor(random() * 6) }, (_, s) => ({
        prescriptionSetId: `set-${index}-${e}-${s}`,
        order: s,
        targetReps: random() < 0.2 ? null : { kind: "RANGE", minReps: 6, maxReps: 10 },
        targetLoad: random() < 0.4 ? null : { amountMilli: 60000, unit: "KG" },
        restSeconds: random() < 0.3 ? null : 90,
        ...(legacy ? {} : { setType: s === 0 && random() < 0.5 ? "WARM_UP" : "WORKING" }),
      })),
    })),
  };
}

describe("readStrengthPrescription — synthetic parity", () => {
  it("M1S1-SYN-001: 2000 synthetic historical-shaped snapshots are all accepted unchanged", () => {
    const random = lcg(20261218);
    for (let i = 0; i < 2000; i += 1) {
      const snapshot = syntheticSnapshot(random, i);
      const before = JSON.stringify(snapshot);
      const result = readStrengthPrescription(snapshot);
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value).toBe(snapshot);
      expect(JSON.stringify(snapshot)).toBe(before);
    }
  });

  it("M1S1-SYN-002: structural corruptions of synthetic snapshots are rejected with a stable path", () => {
    const random = lcg(7);
    let checked = 0;
    for (let i = 0; i < 500; i += 1) {
      const snapshot = syntheticSnapshot(random, i);
      const exercises = snapshot["exercises"] as { sets: unknown[] }[];
      const target = exercises.findIndex((exercise) => exercise.sets.length > 0);
      if (target < 0) continue;
      exercises[target]!.sets[0] = null;
      expect(errorOf(snapshot)).toEqual({
        kind: "INVALID_FIELD",
        path: `exercises[${target}].sets[0]`,
      });
      checked += 1;
    }
    expect(checked).toBeGreaterThan(100);
  });
});
