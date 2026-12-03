-- D165: audience entrances. One row per entrance, its document as a draft and as published, a revision of each, and
-- who keeps it. Generated from the schema, with the change signal below written by hand as every one is (D46).
CREATE TABLE "entrance" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"draft" jsonb NOT NULL,
	"draft_revision" integer NOT NULL,
	"published" jsonb,
	"published_revision" integer,
	"editors" jsonb NOT NULL,
	"publish_kept" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"published_at" timestamp with time zone,
	CONSTRAINT "entrance_published" CHECK (("entrance"."published" IS NULL) = ("entrance"."published_revision" IS NULL) AND ("entrance"."published" IS NULL) = ("entrance"."published_at" IS NULL)),
	CONSTRAINT "entrance_revisions" CHECK ("entrance"."draft_revision" >= 1 AND ("entrance"."published_revision" IS NULL OR "entrance"."published_revision" BETWEEN 1 AND "entrance"."draft_revision"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "entrance_slug" ON "entrance" USING btree ("slug");--> statement-breakpoint
-- The installation-wide counter the entrances move (`SHARED_CONTENT`), a sequence of its own as every counter is.
CREATE SEQUENCE public.content_change_entrances
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;--> statement-breakpoint
-- An entrance made, published, given other editors or removed moves everyone's revision; a change of the draft alone
-- (its document, its revision and its time of change) draws nothing for a reader and moves nothing.
CREATE CONSTRAINT TRIGGER entrance_changed AFTER INSERT OR DELETE OR UPDATE ON public.entrance DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.clew_shared_changed('entrances', 'draft', 'draft_revision', 'updated_at');
