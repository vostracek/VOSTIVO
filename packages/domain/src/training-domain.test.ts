import { describe, expect, it } from "vitest";
import { isTrainingDomain, TRAINING_DOMAINS } from "./training-domain.js";

describe("TrainingDomain — ADR-0012 M1 vocabulary", () => {
  it("M1S1-TD-001: M1 knows exactly one domain, STRENGTH", () => {
    expect(TRAINING_DOMAINS).toEqual(["STRENGTH"]);
  });

  it.each(["FUNCTIONAL_FITNESS", "RUNNING", "COMBAT", "strength", "", null, undefined, 1])(
    "M1S1-TD-002: %s is not an enabled training domain",
    (value) => {
      expect(isTrainingDomain(value)).toBe(false);
    },
  );

  it("M1S1-TD-003: STRENGTH is a training domain", () => {
    expect(isTrainingDomain("STRENGTH")).toBe(true);
  });
});
