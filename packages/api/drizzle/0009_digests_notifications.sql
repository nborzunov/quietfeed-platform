CREATE TABLE "digest_posts" (
	"digest_id" text NOT NULL,
	"post_id" text NOT NULL,
	"rss_link" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "digest_posts_pkey" PRIMARY KEY("digest_id","post_id"),
	CONSTRAINT "digest_posts_digest_id_position_unique" UNIQUE("digest_id","position"),
	CONSTRAINT "digest_posts_position_check" CHECK ("digest_posts"."position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "digests" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"frequency" text NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"period_end" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "digests_user_id_period_start_unique" UNIQUE("user_id","period_start"),
	CONSTRAINT "digests_frequency_check" CHECK ("digests"."frequency" in ('daily', 'weekly')),
	CONSTRAINT "digests_period_check" CHECK ("digests"."period_end" > "digests"."period_start")
);
--> statement-breakpoint
CREATE TABLE "email_deliveries" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"notification_id" text,
	"digest_id" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "email_deliveries_notification_id_unique" UNIQUE("notification_id"),
	CONSTRAINT "email_deliveries_digest_id_unique" UNIQUE("digest_id"),
	CONSTRAINT "email_deliveries_status_check" CHECK ("email_deliveries"."status" in ('pending', 'sent', 'skipped', 'failed')),
	CONSTRAINT "email_deliveries_target_check" CHECK (("email_deliveries"."notification_id" is null) <> ("email_deliveries"."digest_id" is null)),
	CONSTRAINT "email_deliveries_attempts_check" CHECK ("email_deliveries"."attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "image_assets" (
	"origin_url_hash" text PRIMARY KEY NOT NULL,
	"origin_url" text NOT NULL,
	"content_hash" text,
	"variants" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "image_assets_status_check" CHECK ("image_assets"."status" in ('pending', 'ready', 'failed')),
	CONSTRAINT "image_assets_ready_check" CHECK ("image_assets"."status" <> 'ready' or "image_assets"."content_hash" is not null),
	CONSTRAINT "image_assets_attempts_check" CHECK ("image_assets"."attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"type" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"post_id" text,
	"rss_link" text,
	"digest_id" text,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_user_id_dedupe_key_unique" UNIQUE("user_id","dedupe_key"),
	CONSTRAINT "notifications_type_check" CHECK ("notifications"."type" in ('digest', 'new_post', 'new_posts_burst')),
	CONSTRAINT "notifications_target_check" CHECK (("notifications"."type" = 'new_post' and "notifications"."post_id" is not null and "notifications"."rss_link" is not null and "notifications"."digest_id" is null)
            or ("notifications"."type" = 'new_posts_burst' and "notifications"."post_id" is null and "notifications"."rss_link" is not null and "notifications"."digest_id" is null)
            or ("notifications"."type" = 'digest' and "notifications"."post_id" is null and "notifications"."rss_link" is null and "notifications"."digest_id" is not null))
);
--> statement-breakpoint
-- Posts stored before this migration keep a null discovery time, so the first Digest never floods with old Posts.
ALTER TABLE "posts" ADD COLUMN "discovered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "posts" ALTER COLUMN "discovered_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "notify" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "notify_email" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "timezone" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "digest_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "digest_frequency" text DEFAULT 'daily' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "digest_weekday" smallint DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "digest_time" text DEFAULT '12:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "digest_email" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "digest_posts" ADD CONSTRAINT "digest_posts_digest_id_digests_id_fk" FOREIGN KEY ("digest_id") REFERENCES "public"."digests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "digest_posts" ADD CONSTRAINT "digest_posts_post_fk" FOREIGN KEY ("post_id","rss_link") REFERENCES "public"."posts"("id","rss_link") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "digests" ADD CONSTRAINT "digests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_deliveries" ADD CONSTRAINT "email_deliveries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_deliveries" ADD CONSTRAINT "email_deliveries_notification_id_notifications_id_fk" FOREIGN KEY ("notification_id") REFERENCES "public"."notifications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_deliveries" ADD CONSTRAINT "email_deliveries_digest_id_digests_id_fk" FOREIGN KEY ("digest_id") REFERENCES "public"."digests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_rss_link_sources_rss_link_fk" FOREIGN KEY ("rss_link") REFERENCES "public"."sources"("rss_link") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_digest_id_digests_id_fk" FOREIGN KEY ("digest_id") REFERENCES "public"."digests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_post_fk" FOREIGN KEY ("post_id","rss_link") REFERENCES "public"."posts"("id","rss_link") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "email_deliveries_status_updated_at_idx" ON "email_deliveries" USING btree ("status","updated_at");--> statement-breakpoint
CREATE INDEX "image_assets_status_updated_at_idx" ON "image_assets" USING btree ("status","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_user_id_post_id_new_post_unique" ON "notifications" USING btree ("user_id","post_id") WHERE "notifications"."type" = 'new_post';--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_user_id_digest_id_unique" ON "notifications" USING btree ("user_id","digest_id");--> statement-breakpoint
CREATE INDEX "notifications_user_id_created_at_idx" ON "notifications" USING btree ("user_id","created_at","id");--> statement-breakpoint
CREATE INDEX "notifications_user_id_unread_idx" ON "notifications" USING btree ("user_id") WHERE "notifications"."read_at" is null;--> statement-breakpoint
CREATE INDEX "posts_rss_link_discovered_at_idx" ON "posts" USING btree ("rss_link","discovered_at");--> statement-breakpoint
CREATE INDEX "subscriptions_rss_link_notify_idx" ON "subscriptions" USING btree ("rss_link") WHERE "subscriptions"."notify" and "subscriptions"."removed_at" is null;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_digest_frequency_check" CHECK ("users"."digest_frequency" in ('daily', 'weekly'));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_digest_weekday_check" CHECK ("users"."digest_weekday" between 1 and 7);--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_digest_time_check" CHECK ("users"."digest_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');