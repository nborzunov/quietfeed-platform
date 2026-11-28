CREATE TABLE "topics" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"parent_id" text,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "topics_id_user_id_unique" UNIQUE("id","user_id"),
	CONSTRAINT "topics_parent_check" CHECK ("topics"."parent_id" <> "topics"."id"),
	CONSTRAINT "topics_name_check" CHECK (char_length(btrim("topics"."name")) between 1 and 200),
	CONSTRAINT "topics_position_check" CHECK ("topics"."position" >= 0)
);
--> statement-breakpoint
-- posts.pub_date: the text a Source sent (RFC 822/1123, RFC 850, ISO 8601,
-- an empty string or anything else) becomes a timestamp. A value no format reads
-- becomes null ("no publication date"), as the reader treated it before.
CREATE FUNCTION "reader_flow_parse_pub_date"(value text) RETURNS timestamp with time zone
LANGUAGE plpgsql IMMUTABLE
SET "TimeZone" = 'UTC'
SET "DateStyle" = 'ISO, MDY'
AS $$
DECLARE
	cleaned text := btrim(coalesce(value, ''));
BEGIN
	-- A trailing comment such as "(UTC)", then a leading weekday name.
	cleaned := regexp_replace(cleaned, '\s*\([^)]*\)\s*$', '');
	cleaned := regexp_replace(cleaned, '^[A-Za-z]+,\s*', '');
	-- RFC 850 dates ("01-Jun-24").
	cleaned := regexp_replace(cleaned, '^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})', '\1 \2 \3');
	IF cleaned = '' THEN
		RETURN NULL;
	END IF;
	RETURN cleaned::timestamp with time zone;
EXCEPTION
	WHEN invalid_datetime_format OR datetime_field_overflow OR invalid_parameter_value THEN
		RETURN NULL;
END;
$$;--> statement-breakpoint
ALTER TABLE "posts" ALTER COLUMN "pub_date" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "posts" ALTER COLUMN "pub_date" SET DATA TYPE timestamp with time zone USING "reader_flow_parse_pub_date"("pub_date");--> statement-breakpoint
DROP FUNCTION "reader_flow_parse_pub_date"(text);--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "topic_id" text;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "user_posts" ADD COLUMN "playback_position" integer;--> statement-breakpoint
ALTER TABLE "user_posts" ADD COLUMN "playback_duration" integer;--> statement-breakpoint
ALTER TABLE "user_posts" ADD COLUMN "playback_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_posts" ADD COLUMN "read_batch" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "shortcuts" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "topics" ADD CONSTRAINT "topics_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topics" ADD CONSTRAINT "topics_parent_fk" FOREIGN KEY ("parent_id","user_id") REFERENCES "public"."topics"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "topics_user_id_parent_id_idx" ON "topics" USING btree ("user_id","parent_id");--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_topic_fk" FOREIGN KEY ("topic_id","user_id") REFERENCES "public"."topics"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "posts_rss_link_published_idx" ON "posts" USING btree ("rss_link",coalesce("pub_date", '-infinity'::timestamptz),"id");--> statement-breakpoint
CREATE INDEX "subscriptions_user_id_topic_id_idx" ON "subscriptions" USING btree ("user_id","topic_id");--> statement-breakpoint
CREATE INDEX "user_posts_user_id_unread_idx" ON "user_posts" USING btree ("user_id","rss_link") WHERE "user_posts"."read_state" = 'unread';--> statement-breakpoint
CREATE INDEX "user_posts_user_id_favorite_at_idx" ON "user_posts" USING btree ("user_id","favorite_at") WHERE "user_posts"."favorite_at" is not null;--> statement-breakpoint
CREATE INDEX "user_posts_user_id_later_at_idx" ON "user_posts" USING btree ("user_id","later_at") WHERE "user_posts"."later_at" is not null;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_position_check" CHECK ("subscriptions"."position" >= 0);--> statement-breakpoint
ALTER TABLE "user_posts" ADD CONSTRAINT "user_posts_playback_check" CHECK (("user_posts"."playback_position" is null or "user_posts"."playback_position" >= 0)
            and ("user_posts"."playback_duration" is null or "user_posts"."playback_duration" > 0));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_shortcuts_check" CHECK (jsonb_typeof("users"."shortcuts") = 'object');
