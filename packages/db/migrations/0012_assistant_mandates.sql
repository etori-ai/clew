CREATE TABLE "assistant_mandate_use" (
	"execution_id" text PRIMARY KEY NOT NULL,
	"mandate_id" text NOT NULL,
	"conversation_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assistant_mandate" (
	"id" text PRIMARY KEY NOT NULL,
	"person_id" text NOT NULL,
	"connector" text NOT NULL,
	"registration_id" uuid NOT NULL,
	"capability" text NOT NULL,
	"mandate_revision" text NOT NULL,
	"kind" text NOT NULL,
	"conversation_id" text,
	"request_id" text,
	"reserved_by" text,
	"valid_from" timestamp with time zone,
	"valid_until" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "assistant_mandate_kind" CHECK ("assistant_mandate"."kind" IN ('once', 'conversation', 'period', 'ongoing')),
	CONSTRAINT "assistant_mandate_once" CHECK (("assistant_mandate"."kind" = 'once') = ("assistant_mandate"."request_id" IS NOT NULL) AND ("assistant_mandate"."kind" = 'once' OR "assistant_mandate"."reserved_by" IS NULL)),
	CONSTRAINT "assistant_mandate_conversation_scope" CHECK (("assistant_mandate"."kind" = 'conversation') = ("assistant_mandate"."conversation_id" IS NOT NULL)),
	CONSTRAINT "assistant_mandate_period" CHECK (("assistant_mandate"."kind" = 'period' AND "assistant_mandate"."valid_from" IS NOT NULL AND "assistant_mandate"."valid_until" IS NOT NULL AND "assistant_mandate"."valid_from" < "assistant_mandate"."valid_until") OR ("assistant_mandate"."kind" <> 'period' AND "assistant_mandate"."valid_from" IS NULL AND "assistant_mandate"."valid_until" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "assistant_mandate_use" ADD CONSTRAINT "assistant_mandate_use_execution_id_execution_id_fk" FOREIGN KEY ("execution_id") REFERENCES "public"."execution"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_mandate_use" ADD CONSTRAINT "assistant_mandate_use_mandate_id_assistant_mandate_id_fk" FOREIGN KEY ("mandate_id") REFERENCES "public"."assistant_mandate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_mandate" ADD CONSTRAINT "assistant_mandate_person_id_auth_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."auth_person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_mandate" ADD CONSTRAINT "assistant_mandate_connector_connector_id_fk" FOREIGN KEY ("connector") REFERENCES "public"."connector"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_mandate" ADD CONSTRAINT "assistant_mandate_conversation_id_thread_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."thread"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assistant_mandate_use_grant" ON "assistant_mandate_use" USING btree ("mandate_id");--> statement-breakpoint
CREATE INDEX "assistant_mandate_owner" ON "assistant_mandate" USING btree ("person_id","connector","capability");--> statement-breakpoint
CREATE INDEX "assistant_mandate_conversation" ON "assistant_mandate" USING btree ("conversation_id");--> statement-breakpoint
CREATE CONSTRAINT TRIGGER assistant_mandate_content_changed AFTER INSERT OR DELETE OR UPDATE ON public.assistant_mandate DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.clew_content_changed();
