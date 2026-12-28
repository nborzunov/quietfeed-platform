CREATE TABLE "notification_sequences" (
	"user_id" text PRIMARY KEY NOT NULL,
	"sequence" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notification_sequences" ADD CONSTRAINT "notification_sequences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- #73: every way of changing Notifications raises their user's number once per
-- statement, in the same transaction, also from an API instance that predates
-- the number. The row lock makes one user's changes commit in number order; the
-- sort keeps two changes to several users from waiting for each other. Users
-- erased by the same statement need no number.
CREATE FUNCTION "raise_notification_sequence"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	INSERT INTO "notification_sequences" ("user_id", "sequence")
	SELECT "users"."id", 1 FROM "users"
	WHERE "users"."id" IN (SELECT "user_id" FROM "changed")
	ORDER BY "users"."id" COLLATE "C"
	ON CONFLICT ("user_id") DO UPDATE
	SET "sequence" = "notification_sequences"."sequence" + 1;
	RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "notifications_sequence_created" AFTER INSERT ON "notifications"
REFERENCING NEW TABLE AS "changed"
FOR EACH STATEMENT EXECUTE FUNCTION "raise_notification_sequence"();--> statement-breakpoint
CREATE TRIGGER "notifications_sequence_updated" AFTER UPDATE ON "notifications"
REFERENCING NEW TABLE AS "changed"
FOR EACH STATEMENT EXECUTE FUNCTION "raise_notification_sequence"();--> statement-breakpoint
CREATE TRIGGER "notifications_sequence_erased" AFTER DELETE ON "notifications"
REFERENCING OLD TABLE AS "changed"
FOR EACH STATEMENT EXECUTE FUNCTION "raise_notification_sequence"();
