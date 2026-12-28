CREATE TABLE "platform_alerts" (
	"platform" text PRIMARY KEY NOT NULL,
	"alerted_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform_refreshes" (
	"hour" timestamp with time zone NOT NULL,
	"platform" text NOT NULL,
	"result" text NOT NULL,
	"refreshes" integer NOT NULL,
	CONSTRAINT "platform_refreshes_hour_platform_result_pk" PRIMARY KEY("hour","platform","result")
);
--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "platform" text;--> statement-breakpoint
-- The same as `platformGroupOf` (domain/sources/platformHealth.ts); `platformHealthSchema.test.ts` compares them.
UPDATE "sources" SET "platform" = CASE
	WHEN "rss_link" ~ '^https?://(?:(?:www|m)\.)?youtube\.com\.?(?::\d+)?(?:[/?#]|$)' THEN 'youtube'
	WHEN "rss_link" ~ '^https?://open\.spotify\.com/(?:[^?#]*/)?show/+[A-Za-z0-9]{22}(?:[/?#]|$)' THEN 'spotify'
	WHEN "rss_link" ~ '^https?://(?:www\.)?bsky\.app/profile/did:[a-z]+:[\w.:%-]+(?:[?#]|$)' THEN 'bluesky'
	WHEN "rss_link" ~ '^https://t\.me/s/[a-z][a-z0-9_]{3,31}$' THEN 'telegram'
	WHEN "rss_link" ~ '^https://api\.soundcloud\.com/users/\d+$' THEN 'soundcloud'
	WHEN "rss_link" ~ '^https://(?!(?:www|daily|blog|get|help|api)\.)[\w-]+\.bandcamp\.com/music$' THEN 'bandcamp'
	WHEN "rss_link" ~ '^https://vimeo\.com/user\d+$' THEN 'vimeo'
	WHEN "rss_link" ~ '^https://api\.twitch\.tv/helix/users\?id=\d+$' THEN 'twitch'
	WHEN "rss_link" ~ '^https?://[^/?#]+/api/v1/accounts/(?!(?:lookup|search)(?:[?#]|$))\w+(?:[?#]|$)' THEN 'mastodon'
	WHEN "rss_link" ~ '^https?://(?:(?:www|m)\.)?(?:[\w-]+\.)?medium\.com\.?(?::\d+)?/feed(?:[/?#]|$)' THEN 'medium'
	ELSE 'rss'
END;
