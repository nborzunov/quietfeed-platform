CREATE TABLE "import_entries" (
	"run_id" text NOT NULL,
	"position" integer NOT NULL,
	"link" text NOT NULL,
	"title" text,
	"topic_id" text,
	"outcome" text,
	"error" text,
	CONSTRAINT "import_entries_run_id_position_pk" PRIMARY KEY("run_id","position"),
	CONSTRAINT "import_entries_outcome_check" CHECK ("import_entries"."outcome" in ('subscribed', 'alreadySubscribed', 'failed')),
	CONSTRAINT "import_entries_error_check" CHECK (("import_entries"."outcome" is not distinct from 'failed') = ("import_entries"."error" is not null))
);
--> statement-breakpoint
CREATE TABLE "import_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"round" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "import_runs_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "mute_rules" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"phrase" text NOT NULL,
	"field" text NOT NULL,
	"scope" text NOT NULL,
	"topic_id" text,
	"rss_link" text,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "mute_rules_field_check" CHECK ("mute_rules"."field" in ('title', 'titleAndText')),
	CONSTRAINT "mute_rules_scope_check" CHECK ("mute_rules"."scope" in ('all', 'topic', 'subscription')
            and ("mute_rules"."scope" = 'subscription') = ("mute_rules"."rss_link" is not null)
            and ("mute_rules"."scope" = 'topic' or "mute_rules"."topic_id" is null))
);
--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "is_short" boolean;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "hide_shorts" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_posts" ADD COLUMN "muted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_posts" ADD COLUMN "mute_reason" text;--> statement-breakpoint
ALTER TABLE "user_posts" ADD COLUMN "mute_rule_id" text;--> statement-breakpoint
ALTER TABLE "import_entries" ADD CONSTRAINT "import_entries_run_id_import_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."import_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_entries" ADD CONSTRAINT "import_entries_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_runs" ADD CONSTRAINT "import_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mute_rules" ADD CONSTRAINT "mute_rules_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mute_rules" ADD CONSTRAINT "mute_rules_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mute_rules" ADD CONSTRAINT "mute_rules_rss_link_sources_rss_link_fk" FOREIGN KEY ("rss_link") REFERENCES "public"."sources"("rss_link") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_entries_topic_id_idx" ON "import_entries" USING btree ("topic_id");--> statement-breakpoint
CREATE INDEX "mute_rules_user_id_idx" ON "mute_rules" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "mute_rules_topic_id_idx" ON "mute_rules" USING btree ("topic_id");--> statement-breakpoint
CREATE INDEX "mute_rules_rss_link_idx" ON "mute_rules" USING btree ("rss_link");--> statement-breakpoint
ALTER TABLE "user_posts" ADD CONSTRAINT "user_posts_mute_rule_id_mute_rules_id_fk" FOREIGN KEY ("mute_rule_id") REFERENCES "public"."mute_rules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_posts_user_id_muted_idx" ON "user_posts" USING btree ("user_id","rss_link","post_id") WHERE "user_posts"."muted_at" is not null;--> statement-breakpoint
CREATE INDEX "user_posts_mute_rule_id_idx" ON "user_posts" USING btree ("mute_rule_id") WHERE "user_posts"."mute_rule_id" is not null;--> statement-breakpoint
ALTER TABLE "user_posts" ADD CONSTRAINT "user_posts_mute_check" CHECK (("user_posts"."muted_at" is null) = ("user_posts"."mute_reason" is null)
            and ("user_posts"."muted_at" is null or "user_posts"."read_state" = 'read')
            and ("user_posts"."mute_reason" is null or "user_posts"."mute_reason" in ('rule', 'short'))
            and ("user_posts"."mute_reason" is not distinct from 'rule') = ("user_posts"."mute_rule_id" is not null));