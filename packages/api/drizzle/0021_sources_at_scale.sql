CREATE TABLE "site_waits" (
	"site" text PRIMARY KEY NOT NULL,
	"until" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "site" text;--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "due_at" timestamp with time zone DEFAULT now();--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "popular" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_active_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "sources_due_at_idx" ON "sources" USING btree ("due_at");--> statement-breakpoint
-- Read as text: a stored error may hold a NUL, which jsonb refuses. Quotes inside it are escaped.
-- The same as `siteOf` (domain/sources/site.ts); `sourcesAtScaleSchema.test.ts` compares them.
UPDATE "sources" SET
	"site" = coalesce(
		substring("host" from '(?:^|\.)((?:bandcamp|blogspot|medium|soundcloud|substack|tumblr|wordpress|youtube)\.com)$'),
		"host",
		"sources"."rss_link"
	),
	"due_at" = CASE
		WHEN coalesce(substring("refresh_state" from '"automaticFailures":(\d+)')::int, 0) >= 14 THEN NULL
		ELSE to_timestamp(coalesce(substring("refresh_state" from '"dueAt":(\d+)')::numeric, 0) / 1000)
	END
FROM (
	SELECT "rss_link" AS "link", regexp_replace(lower(substring("rss_link" from '^[a-z]+://(?:[^/?#@]*@)?([^/:?#]+)')), '^www\.|\.$', '', 'g') AS "host"
	FROM "sources"
) AS "hosts"
WHERE "hosts"."link" = "sources"."rss_link";
