-- D165: a person's stars on things of entrances ("Mina verktyg" on Start). One row per star: the person, the entrance
-- and the thing's reference in it with the SHA-256 of the reference it is compared by, nothing of the thing. A row goes
-- with its person and with its entrance. Generated from the schema, with the change signal below written by hand as
-- every one is (D46).
CREATE TABLE "entrance_star" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"person_id" text NOT NULL,
	"entrance_id" text NOT NULL,
	"ref" text NOT NULL,
	"ref_hash" text NOT NULL,
	"starred_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "entrance_star" ADD CONSTRAINT "entrance_star_person_id_auth_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."auth_person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entrance_star" ADD CONSTRAINT "entrance_star_entrance_id_entrance_id_fk" FOREIGN KEY ("entrance_id") REFERENCES "public"."entrance"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "entrance_star_thing" ON "entrance_star" USING btree ("person_id","entrance_id","ref_hash");--> statement-breakpoint
CREATE INDEX "entrance_star_person" ON "entrance_star" USING btree ("person_id","id");--> statement-breakpoint
CREATE INDEX "entrance_star_entrance" ON "entrance_star" USING btree ("entrance_id");--> statement-breakpoint
-- A star added or taken away moves its person's content counter: their Start and an entrance's stars draw it.
CREATE CONSTRAINT TRIGGER entrance_star_content_changed AFTER INSERT OR DELETE OR UPDATE ON public.entrance_star DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.clew_content_changed();
