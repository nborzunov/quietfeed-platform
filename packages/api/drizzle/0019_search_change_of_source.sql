-- Search finds a Post by its Source, so moving it to another one is a change too.
DROP TRIGGER "posts_search_edited" ON "posts";--> statement-breakpoint
CREATE TRIGGER "posts_search_edited" AFTER UPDATE ON "posts"
FOR EACH ROW WHEN (
	(OLD."rss_link", OLD."title", OLD."content", OLD."content_snippet", OLD."summary", OLD."pub_date")
	IS DISTINCT FROM
	(NEW."rss_link", NEW."title", NEW."content", NEW."content_snippet", NEW."summary", NEW."pub_date")
) EXECUTE FUNCTION "record_search_index_change"();
