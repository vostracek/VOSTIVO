/**
 * ADR-0012 (sport discriminator), M1 Slice 1: the vocabulary of training
 * domains. Shared Core concept — it names which sport vertical owns a
 * session or program, never how that sport trains.
 *
 * Only `STRENGTH` exists in M1. Another value is added only together with
 * its own accepted vertical (ADR-0011 FF details remain PROPOSED), because
 * a future Postgres enum value cannot be removed once added.
 *
 * Slice 1 introduces the vocabulary only: nothing stores or sends it yet
 * (the `owning_domain` column and wire field are later M1 slices).
 */
export const TRAINING_DOMAINS = ["STRENGTH"] as const;

export type TrainingDomain = (typeof TRAINING_DOMAINS)[number];

export function isTrainingDomain(value: unknown): value is TrainingDomain {
  return typeof value === "string" && (TRAINING_DOMAINS as readonly string[]).includes(value);
}
