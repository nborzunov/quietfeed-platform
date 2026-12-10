-- #77: older Posts load a Source's whole history; `capped` is no longer a state.
ALTER TABLE "source_histories" DROP CONSTRAINT "source_histories_state_check";--> statement-breakpoint
UPDATE "source_histories" SET "state" = 'complete', "cursor" = NULL WHERE "state" = 'capped';--> statement-breakpoint
ALTER TABLE "source_histories" ADD CONSTRAINT "source_histories_state_check" CHECK ("source_histories"."state" in ('loading', 'complete', 'failed'));
