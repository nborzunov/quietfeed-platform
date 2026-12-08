-- Playback that readers never saw as a position (a column missing, or past the duration) is no position.
UPDATE "user_posts" SET "playback_position" = NULL, "playback_duration" = NULL, "playback_updated_at" = NULL
WHERE ("playback_position" IS NOT NULL OR "playback_duration" IS NOT NULL OR "playback_updated_at" IS NOT NULL)
  AND ("playback_position" IS NULL OR "playback_duration" IS NULL OR "playback_updated_at" IS NULL OR "playback_position" > "playback_duration");--> statement-breakpoint
ALTER TABLE "user_posts" DROP CONSTRAINT "user_posts_playback_check";--> statement-breakpoint
ALTER TABLE "user_posts" ADD CONSTRAINT "user_posts_playback_check" CHECK (("user_posts"."playback_position" is null or "user_posts"."playback_position" >= 0)
            and ("user_posts"."playback_duration" is null or "user_posts"."playback_duration" > 0)
            and ("user_posts"."playback_position" is null) = ("user_posts"."playback_updated_at" is null)
            and ("user_posts"."playback_duration" is null or "user_posts"."playback_position" is not null));--> statement-breakpoint
-- No row means the default state (read, in no collection, no playback): rows equal to it go, including rows kept only for the Undo of an earlier Mark all as read.
DELETE FROM "user_posts"
WHERE "read_state" = 'read' AND "favorite_at" IS NULL AND "later_at" IS NULL AND "playback_position" IS NULL;--> statement-breakpoint
UPDATE "user_posts" SET "read_batch" = NULL WHERE "read_batch" IS NOT NULL;
