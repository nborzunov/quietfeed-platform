CREATE SEQUENCE "public"."search_index_revision" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1000 CACHE 1;--> statement-breakpoint
CREATE TABLE "search_index_changes" (
	"post_id" text PRIMARY KEY NOT NULL,
	"revision" bigint DEFAULT nextval('search_index_revision') NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rejected_at" timestamp with time zone
);
--> statement-breakpoint
-- #30: every way of writing a Post records that its search copy may be out of
-- date, in the same transaction; `search.sync` then sends it to Elasticsearch.
CREATE FUNCTION "record_search_index_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	INSERT INTO "search_index_changes" ("post_id") VALUES (coalesce(NEW."id", OLD."id"))
	ON CONFLICT ("post_id") DO UPDATE
	SET "revision" = nextval('search_index_revision'), "changed_at" = now(), "rejected_at" = NULL;
	RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "posts_search_stored_or_erased" AFTER INSERT OR DELETE ON "posts"
FOR EACH ROW EXECUTE FUNCTION "record_search_index_change"();--> statement-breakpoint
-- A crawl rewrites every Post of a feed; only a change search can see counts.
CREATE TRIGGER "posts_search_edited" AFTER UPDATE ON "posts"
FOR EACH ROW WHEN (
	(OLD."title", OLD."content", OLD."content_snippet", OLD."summary", OLD."pub_date")
	IS DISTINCT FROM
	(NEW."title", NEW."content", NEW."content_snippet", NEW."summary", NEW."pub_date")
) EXECUTE FUNCTION "record_search_index_change"();
