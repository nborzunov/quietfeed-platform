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
ALTER TABLE "import_entries" ADD CONSTRAINT "import_entries_run_id_import_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."import_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_entries" ADD CONSTRAINT "import_entries_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_runs" ADD CONSTRAINT "import_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_entries_topic_id_idx" ON "import_entries" USING btree ("topic_id");