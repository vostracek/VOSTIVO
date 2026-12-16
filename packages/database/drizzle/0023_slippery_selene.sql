SET LOCAL lock_timeout = '5s';--> statement-breakpoint
CREATE INDEX "performed_exercises_workout_session_id_idx" ON "app"."performed_exercises" USING btree ("workout_session_id");
