-- D168: the year plan, an owned domain. One entry of an organisation's year: template text an administrator wrote,
-- when it is on, from how many days before it shows, the unit whose managers it is for (null for every manager) and
-- whether it asks the manager to do something, which lifts it on Hem while it is on.
CREATE TABLE "year_plan_entry" (
	"id" text PRIMARY KEY NOT NULL,
	"organisation_id" text NOT NULL,
	"revision" integer NOT NULL,
	"title" text NOT NULL,
	"body" text,
	"link" jsonb,
	"time" jsonb NOT NULL,
	"show_days_before" integer NOT NULL,
	"unit_id" text,
	"focus" boolean NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "year_plan_entry_revision" CHECK ("year_plan_entry"."revision" >= 1),
	CONSTRAINT "year_plan_entry_show_days" CHECK ("year_plan_entry"."show_days_before" BETWEEN 0 AND 90)
);
--> statement-breakpoint
CREATE INDEX "year_plan_entry_organisation" ON "year_plan_entry" USING btree ("organisation_id","created_at","id");
--> statement-breakpoint
-- The change signal (D46), hand-written as every one is: a change of an entry moves the installation-wide counter
-- `year-plan`, which everyone's revision folds in, at most once a transaction.
CREATE SEQUENCE public.content_change_year_plan
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER year_plan_entry_changed AFTER INSERT OR DELETE OR UPDATE ON public.year_plan_entry DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.clew_shared_changed('year-plan');
