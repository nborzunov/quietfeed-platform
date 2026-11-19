ALTER TABLE "subscriptions" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "subscribed_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "user_posts" ADD COLUMN "favorite_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_posts" ADD COLUMN "later_at" timestamp with time zone;