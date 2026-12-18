import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * ADR-0012 C1 regression guard: production code reads a stored Strength
 * prescription only through `readStrengthPrescription` /
 * `requireStrengthPrescription`. No production file may cast to
 * `WorkoutPrescriptionV1`, except the reader's own single audited
 * narrowing point.
 */
const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SCANNED_ROOTS = ["apps", "packages"];
const SKIPPED_DIRECTORIES = new Set([
  "node_modules",
  "dist",
  "build",
  ".expo",
  ".next",
  ".turbo",
  "android",
  "ios",
  "coverage",
]);
const ALLOWED = new Set([
  ["packages", "domain", "src", "workout", "read-strength-prescription.ts"].join(sep),
]);
const CAST = /\bas\s+(?:unknown\s+as\s+)?WorkoutPrescriptionV1\b/;

function productionSourceFiles(directory: string, found: string[] = []): string[] {
  for (const entry of readdirSync(directory)) {
    if (SKIPPED_DIRECTORIES.has(entry)) continue;
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) productionSourceFiles(path, found);
    else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry) && !entry.endsWith(".d.ts"))
      found.push(path);
  }
  return found;
}

function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

describe("ADR-0012 C1 guard — no unchecked WorkoutPrescriptionV1 casts in production code", () => {
  it("M1S1-GUARD-001: only the typed reader narrows to WorkoutPrescriptionV1", () => {
    const files = SCANNED_ROOTS.flatMap((root) => productionSourceFiles(join(REPO_ROOT, root)));
    expect(files.length).toBeGreaterThan(100);
    const offenders = files
      .map((file) => relative(REPO_ROOT, file))
      .filter(
        (file) =>
          !ALLOWED.has(file) &&
          CAST.test(withoutComments(readFileSync(join(REPO_ROOT, file), "utf8"))),
      );
    expect(offenders).toEqual([]);
  });

  it("M1S1-GUARD-002: the guard pattern really detects both cast forms", () => {
    expect(CAST.test("const s = row.snapshot as WorkoutPrescriptionV1;")).toBe(true);
    expect(CAST.test("prescription: dto.prescription as unknown as WorkoutPrescriptionV1,")).toBe(
      true,
    );
    expect(CAST.test("// a comment mentioning WorkoutPrescriptionV1")).toBe(false);
  });
});
