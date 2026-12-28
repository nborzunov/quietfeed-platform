ALTER TABLE "posts" ADD COLUMN "article_state" text;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "article_tries" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "article_tried_at" timestamp with time zone;