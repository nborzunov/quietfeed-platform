ALTER TABLE "source_histories" ADD COLUMN "checkpoint" text;--> statement-breakpoint
ALTER TABLE "source_histories" ADD COLUMN "checkpoint_pages" integer;--> statement-breakpoint
ALTER TABLE "source_histories" ADD CONSTRAINT "source_histories_checkpoint_check" CHECK (("source_histories"."checkpoint" is null) = ("source_histories"."checkpoint_pages" is null));