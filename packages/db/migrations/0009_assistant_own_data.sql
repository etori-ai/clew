-- D176 item 9: the assistant's own data in Clew, which is the person's: the reminders it keeps for them (a task, one
-- scheduled job per generation, written with the row) and the notes it writes because they asked it to remember
-- something. A row goes with its person; the conversation it was written in, and the work item a reminder's latest
-- occurrence became, are references that go when the thread does. Generated from the schema, with the change signals
-- below written by hand as every one is (D46).
CREATE TABLE "assistant_note" (
	"id" text PRIMARY KEY NOT NULL,
	"person_id" text NOT NULL,
	"text" text NOT NULL,
	"conversation_id" text,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assistant_task" (
	"id" text PRIMARY KEY NOT NULL,
	"person_id" text NOT NULL,
	"kind" text NOT NULL,
	"text" text NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"first_due_at" timestamp with time zone NOT NULL,
	"every" text,
	"state" text NOT NULL,
	"generation" integer NOT NULL,
	"conversation_id" text,
	"item_id" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "assistant_task_kind" CHECK ("assistant_task"."kind" IN ('reminder')),
	CONSTRAINT "assistant_task_state" CHECK ("assistant_task"."state" IN ('active', 'done', 'cancelled', 'blocked')),
	CONSTRAINT "assistant_task_every" CHECK ("assistant_task"."every" IS NULL OR "assistant_task"."every" IN ('day', 'weekday', 'week', 'month')),
	CONSTRAINT "assistant_task_generation" CHECK ("assistant_task"."generation" >= 1)
);
--> statement-breakpoint
ALTER TABLE "assistant_note" ADD CONSTRAINT "assistant_note_person_id_auth_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."auth_person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_note" ADD CONSTRAINT "assistant_note_conversation_id_thread_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."thread"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_task" ADD CONSTRAINT "assistant_task_person_id_auth_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."auth_person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_task" ADD CONSTRAINT "assistant_task_conversation_id_thread_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."thread"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_task" ADD CONSTRAINT "assistant_task_item_id_thread_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."thread"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assistant_note_person" ON "assistant_note" USING btree ("person_id","created_at");--> statement-breakpoint
CREATE INDEX "assistant_note_conversation" ON "assistant_note" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "assistant_task_person" ON "assistant_task" USING btree ("person_id","state","due_at");--> statement-breakpoint
CREATE INDEX "assistant_task_conversation" ON "assistant_task" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "assistant_task_item" ON "assistant_task" USING btree ("item_id");--> statement-breakpoint
-- A reminder or a note written, changed or taken away moves its person's content counter: their own list draws it.
CREATE CONSTRAINT TRIGGER assistant_task_content_changed AFTER INSERT OR DELETE OR UPDATE ON public.assistant_task DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.clew_content_changed();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER assistant_note_content_changed AFTER INSERT OR DELETE OR UPDATE ON public.assistant_note DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.clew_content_changed();
