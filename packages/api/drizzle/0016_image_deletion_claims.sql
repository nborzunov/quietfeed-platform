-- #80: a queued key stays queued until `images:prune` has deleted its object;
-- claimed_by names the run deleting it, and any other run claims it again.
ALTER TABLE "image_object_deletions" ADD COLUMN "claimed_by" text;
