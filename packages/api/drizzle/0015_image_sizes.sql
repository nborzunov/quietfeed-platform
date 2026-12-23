-- #80: images keep no original bytes. Each original's object waits in
-- image_object_deletions until `pnpm --filter api images:prune` deletes it from
-- object storage (it also folds duplicate copies), and no asset lists it any more.
CREATE TABLE "image_object_deletions" (
	"key" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
INSERT INTO "image_object_deletions" ("key")
SELECT "variants"->>'original' FROM "image_assets"
WHERE "variants" ? 'original' AND "variants"->>'original' IS NOT NULL
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "image_assets" SET "variants" = "variants" - 'original' WHERE "variants" ? 'original';
