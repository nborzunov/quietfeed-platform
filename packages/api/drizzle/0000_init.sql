CREATE TABLE "posts" (
	"id" text PRIMARY KEY NOT NULL,
	"rss_link" text NOT NULL,
	"title" text NOT NULL,
	"link" text NOT NULL,
	"pub_date" text NOT NULL,
	"content" text NOT NULL,
	"content_snippet" text NOT NULL,
	"summary" text NOT NULL,
	CONSTRAINT "posts_id_rss_link_unique" UNIQUE("id","rss_link")
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"rss_link" text PRIMARY KEY NOT NULL,
	"title" text,
	"last_fetch_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"user_id" text NOT NULL,
	"rss_link" text NOT NULL,
	CONSTRAINT "subscriptions_pkey" PRIMARY KEY("user_id","rss_link")
);
--> statement-breakpoint
CREATE TABLE "user_posts" (
	"user_id" text NOT NULL,
	"post_id" text NOT NULL,
	"rss_link" text NOT NULL,
	"read_state" text NOT NULL,
	CONSTRAINT "user_posts_pkey" PRIMARY KEY("user_id","post_id"),
	CONSTRAINT "user_posts_read_state_check" CHECK ("user_posts"."read_state" in ('read', 'unread'))
);
--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_rss_link_sources_rss_link_fk" FOREIGN KEY ("rss_link") REFERENCES "public"."sources"("rss_link") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_rss_link_sources_rss_link_fk" FOREIGN KEY ("rss_link") REFERENCES "public"."sources"("rss_link") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_posts" ADD CONSTRAINT "user_posts_post_fk" FOREIGN KEY ("post_id","rss_link") REFERENCES "public"."posts"("id","rss_link") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "posts_rss_link_idx" ON "posts" USING btree ("rss_link");--> statement-breakpoint
CREATE INDEX "subscriptions_rss_link_idx" ON "subscriptions" USING btree ("rss_link");--> statement-breakpoint
CREATE INDEX "user_posts_user_id_rss_link_idx" ON "user_posts" USING btree ("user_id","rss_link");