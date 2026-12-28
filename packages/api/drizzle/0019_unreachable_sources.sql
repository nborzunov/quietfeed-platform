ALTER TABLE "source_histories" DROP CONSTRAINT "source_histories_state_check";--> statement-breakpoint
ALTER TABLE "source_histories" DROP CONSTRAINT "source_histories_counts_check";--> statement-breakpoint
ALTER TABLE "source_histories" ADD COLUMN IF NOT EXISTS "failures" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "source_histories" ADD CONSTRAINT "source_histories_state_check" CHECK ("source_histories"."state" in ('loading', 'complete', 'failed', 'unreachable'));--> statement-breakpoint
ALTER TABLE "source_histories" ADD CONSTRAINT "source_histories_counts_check" CHECK ("source_histories"."pages" >= 0 and "source_histories"."loaded" >= 0 and "source_histories"."failures" >= 0);