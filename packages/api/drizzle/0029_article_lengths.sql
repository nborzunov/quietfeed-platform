-- Articles stored before get their reading time, as `readingLength` works it
-- out (domain/posts/postLength.ts): 230 words a minute, or 500 characters of
-- a script without spaces. Short Posts of a Source whose recent Posts are
-- mostly short stay without one: they are only summaries (`isSummaryOnly`).
WITH "texts" AS MATERIALIZED (
	SELECT "posts"."id", "posts"."rss_link", "posts"."pub_date", "posts"."content", "posts"."link",
		"sources"."platform" IN ('bluesky', 'mastodon', 'telegram') IS TRUE AS "social",
		btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
			CASE WHEN "posts"."content" = '' THEN "posts"."summary" ELSE "posts"."content" END,
			'<!--.*?-->', ' ', 'g'),
			'<script\M.*?</script[^>]*>', ' ', 'gi'),
			'<style\M.*?</style[^>]*>', ' ', 'gi'),
			'</?[a-z!?][^>]*>', ' ', 'gi'),
			'&nbsp;|&#160;', ' ', 'gi'),
			'&(#\d+|#x[0-9a-f]+|[a-z]+\d*);', '.', 'gi'),
			'\s{2,}|[\t\n\r\f\v]', ' ', 'g')) AS "text"
	FROM "posts" JOIN "sources" ON "sources"."rss_link" = "posts"."rss_link"
	WHERE "posts"."length_seconds" IS NULL AND ("sources"."kind" IS NULL OR "sources"."kind" = 'posts')
), "ranked" AS (
	SELECT "id", "rss_link", "link", "social", "text", length("text") < 1000 AND NOT (length("text") < 40 AND "content" ~* '<img\M') AS "short",
		row_number() OVER (PARTITION BY "rss_link" ORDER BY "pub_date" DESC NULLS LAST, "id") AS "place"
	FROM "texts"
), "summary_only" AS (
	SELECT "rss_link" FROM "ranked" WHERE "place" <= 10 AND NOT "social"
	GROUP BY "rss_link" HAVING count(*) FILTER (WHERE "short") >= count(*) * 0.8
), "spaced" AS MATERIALIZED (
	-- Words with single spaces between them, without the characters counted one by one.
	SELECT *, btrim(regexp_replace(
		regexp_replace("text", '[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]', ' ', 'g'),
		'\s{2,}', ' ', 'g')) AS "words",
		length("text") - length(regexp_replace("text", '[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]', '', 'g')) AS "characters"
	FROM "ranked"
), "lengths" AS (
	SELECT "id", ceil(
		CASE WHEN "words" = '' THEN 0 ELSE length("words") - length(replace("words", ' ', '')) + 1 END * 60 / 230.0
		+ "characters" * 60 / 500.0
	)::int AS "seconds"
	FROM "spaced"
	-- A Post that links to a YouTube video gets the video's length instead.
	WHERE "link" !~* '^https?://(www\.|m\.)?youtube\.com/(shorts/|watch\?)' AND NOT ("short" AND "rss_link" IN (SELECT "rss_link" FROM "summary_only"))
)
UPDATE "posts" SET "length_seconds" = "lengths"."seconds"
FROM "lengths"
WHERE "lengths"."id" = "posts"."id" AND "lengths"."seconds" BETWEEN 1 AND 360000;
