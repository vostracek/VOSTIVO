import { appSchema } from "./identity.js";

/**
 * ADR-0012 sport discriminator. M1 knows exactly one value; a second one is
 * added only by its vertical's own accepted ADR (a new enum value is
 * irreversible). Mirrors `TRAINING_DOMAINS` in `@vostivo/domain` (kept equal
 * by apps/api/src/workout/owning-domain.m1s2.test.ts M1S2-UNIT-001; this
 * package does not depend on the domain package).
 */
export const TRAINING_DOMAIN_VALUES = ["STRENGTH"] as const;
export const trainingDomainEnum = appSchema.enum("training_domain", TRAINING_DOMAIN_VALUES);

/** The only domain whose sessions and programs the Strength vertical reads, routes and evaluates. */
export const STRENGTH_DOMAIN = "STRENGTH" as const;
