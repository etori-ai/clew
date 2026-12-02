-- D159: an employment may carry the directory's own id for it, one row of a person at most with a given id, and the
-- directory's mark on the person's main employment, which the list is written with first. Positions count from 0,
-- as every list has been written, so the row at 0 is the first one read and the only one the mark may stand on. The
-- rows held before carry neither an id nor a mark: their first is the main one as it was.
ALTER TABLE "auth_employment" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "auth_employment" ADD COLUMN "is_primary" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "auth_employment_external_id" ON "auth_employment" USING btree ("person_id","external_id") WHERE "auth_employment"."external_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "auth_employment" ADD CONSTRAINT "auth_employment_position_from_zero" CHECK ("auth_employment"."position" >= 0);--> statement-breakpoint
ALTER TABLE "auth_employment" ADD CONSTRAINT "auth_employment_primary_first" CHECK (NOT "auth_employment"."is_primary" OR "auth_employment"."position" = 0);