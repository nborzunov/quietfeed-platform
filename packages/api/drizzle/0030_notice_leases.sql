CREATE TABLE "notice_leases" (
	"rss_link" text PRIMARY KEY NOT NULL,
	"address" text NOT NULL,
	"secret" text NOT NULL,
	"ask_at" timestamp with time zone NOT NULL,
	"asked_at" timestamp with time zone,
	"lease_until" timestamp with time zone,
	"noticed_at" timestamp with time zone,
	"ending" boolean DEFAULT false NOT NULL,
	CONSTRAINT "notice_leases_address_unique" UNIQUE("address")
);
--> statement-breakpoint
CREATE INDEX "notice_leases_ask_at_idx" ON "notice_leases" USING btree ("ask_at");