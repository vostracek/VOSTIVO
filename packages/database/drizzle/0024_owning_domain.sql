SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE TYPE "app"."training_domain" AS ENUM('STRENGTH');--> statement-breakpoint
ALTER TABLE "app"."workout_sessions" ADD COLUMN "owning_domain" "app"."training_domain" DEFAULT 'STRENGTH' NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."programs" ADD COLUMN "owning_domain" "app"."training_domain" DEFAULT 'STRENGTH' NOT NULL;--> statement-breakpoint
CREATE FUNCTION "app"."forbid_owning_domain_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- ADR-0012 R1 (MS-18): a session's or program's sport is fixed at insert; history is never re-labelled.
  IF NEW.owning_domain IS DISTINCT FROM OLD.owning_domain THEN
    RAISE EXCEPTION 'owning_domain is immutable (%.%)', TG_TABLE_SCHEMA, TG_TABLE_NAME
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "workout_sessions_owning_domain_immutable" BEFORE UPDATE OF "owning_domain" ON "app"."workout_sessions" FOR EACH ROW EXECUTE FUNCTION "app"."forbid_owning_domain_change"();--> statement-breakpoint
CREATE TRIGGER "programs_owning_domain_immutable" BEFORE UPDATE OF "owning_domain" ON "app"."programs" FOR EACH ROW EXECUTE FUNCTION "app"."forbid_owning_domain_change"();
