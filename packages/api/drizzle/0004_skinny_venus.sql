ALTER TABLE "sources" DROP CONSTRAINT "sources_kind_check";--> statement-breakpoint
UPDATE "sources" SET "kind" = 'posts' WHERE "kind" IS NULL;--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_kind_check" CHECK ("sources"."kind" is null or "sources"."kind" in ('video', 'podcast', 'posts'));