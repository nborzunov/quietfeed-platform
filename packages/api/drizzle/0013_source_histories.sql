CREATE TABLE "source_histories" (
	"rss_link" text PRIMARY KEY NOT NULL,
	"state" text NOT NULL,
	"cursor" text,
	"pages" integer DEFAULT 0 NOT NULL,
	"loaded" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"error" text,
	CONSTRAINT "source_histories_state_check" CHECK ("source_histories"."state" in ('loading', 'complete', 'capped', 'failed')),
	CONSTRAINT "source_histories_counts_check" CHECK ("source_histories"."pages" >= 0 and "source_histories"."loaded" >= 0)
);
--> statement-breakpoint
ALTER TABLE "source_histories" ADD CONSTRAINT "source_histories_rss_link_sources_rss_link_fk" FOREIGN KEY ("rss_link") REFERENCES "public"."sources"("rss_link") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "source_histories_loading_idx" ON "source_histories" USING btree ("updated_at") WHERE "source_histories"."state" = 'loading';