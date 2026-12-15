-- D176 item 9, step 6: the assistant's standing tasks ("uppdrag") beside its reminders in `assistant_task`, set off by
-- a time or by a connection (`on_connector`), pending until carried out as the person while they are present, with how
-- the last run went; the person's switch that stops new notes (`assistant_memory`, on without a row); and the two
-- reads the steps add: a person's activity from the audit rows of the assistant's three actors (`audit_assistant_owner`,
-- a partial index built while the audit table takes no writes) and a person's most recently active session
-- (`auth_session_person`). Generated from the schema, with the change signal below written by hand as every one is
-- (D46).
CREATE TABLE "assistant_memory" (
	"person_id" text PRIMARY KEY NOT NULL,
	"keep_notes" boolean NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assistant_task" DROP CONSTRAINT "assistant_task_kind";--> statement-breakpoint
ALTER TABLE "assistant_task" ALTER COLUMN "due_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "assistant_task" ALTER COLUMN "first_due_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "assistant_task" ADD COLUMN "on_connector" text;--> statement-breakpoint
ALTER TABLE "assistant_task" ADD COLUMN "pending_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "assistant_task" ADD COLUMN "waiting_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "assistant_task" ADD COLUMN "seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "assistant_task" ADD COLUMN "last_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "assistant_task" ADD COLUMN "last_outcome" text;--> statement-breakpoint
ALTER TABLE "assistant_task" ADD COLUMN "last_conversation_id" text;--> statement-breakpoint
ALTER TABLE "assistant_memory" ADD CONSTRAINT "assistant_memory_person_id_auth_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."auth_person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_task" ADD CONSTRAINT "assistant_task_last_conversation_id_thread_id_fk" FOREIGN KEY ("last_conversation_id") REFERENCES "public"."thread"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assistant_task_last_conversation" ON "assistant_task" USING btree ("last_conversation_id");--> statement-breakpoint
CREATE INDEX "audit_assistant_owner" ON "audit" USING btree (("details" ->> 'owner'),"created_at" DESC NULLS FIRST,"id" DESC NULLS FIRST) WHERE "audit"."actor" IN ('assistant:turn', 'assistant:reminder', 'assistant:task');--> statement-breakpoint
CREATE INDEX "auth_session_person" ON "auth_session" USING btree ("person_id","idle_expires_at");--> statement-breakpoint
ALTER TABLE "assistant_task" ADD CONSTRAINT "assistant_task_set_off" CHECK (("assistant_task"."kind" = 'reminder' AND "assistant_task"."due_at" IS NOT NULL AND "assistant_task"."on_connector" IS NULL) OR ("assistant_task"."kind" = 'task' AND ("assistant_task"."due_at" IS NULL) <> ("assistant_task"."on_connector" IS NULL)));--> statement-breakpoint
ALTER TABLE "assistant_task" ADD CONSTRAINT "assistant_task_first_due" CHECK (("assistant_task"."due_at" IS NULL) = ("assistant_task"."first_due_at" IS NULL));--> statement-breakpoint
ALTER TABLE "assistant_task" ADD CONSTRAINT "assistant_task_every_timed" CHECK ("assistant_task"."every" IS NULL OR "assistant_task"."due_at" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "assistant_task" ADD CONSTRAINT "assistant_task_last_outcome" CHECK ("assistant_task"."last_outcome" IS NULL OR "assistant_task"."last_outcome" IN ('answered', 'failed'));--> statement-breakpoint
ALTER TABLE "assistant_task" ADD CONSTRAINT "assistant_task_kind" CHECK ("assistant_task"."kind" IN ('reminder', 'task'));--> statement-breakpoint
-- The memory switch changed moves its person's content counter: their page of notes draws it.
CREATE CONSTRAINT TRIGGER assistant_memory_content_changed AFTER INSERT OR DELETE OR UPDATE ON public.assistant_memory DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.clew_content_changed();
