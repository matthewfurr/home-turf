CREATE TABLE "log_entry" (
	"id" text PRIMARY KEY NOT NULL,
	"sequence" integer GENERATED ALWAYS AS IDENTITY (sequence name "log_entry_sequence_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"task_id" text,
	"task_title" text NOT NULL,
	"action" text NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" text,
	"actor_name" text NOT NULL,
	"occurred_on" date NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "task" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"notes" text NOT NULL,
	"area_id" text,
	"due_start" date NOT NULL,
	"due_end" date NOT NULL,
	"status" text NOT NULL,
	"origin" text NOT NULL,
	"source_url" text,
	"anchor_event_id" text,
	"anchor_edge" text,
	"anchor_offset_days" integer,
	"anchor_window_days" integer,
	"pinned" boolean DEFAULT false NOT NULL,
	"completed_on" date,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "task_window_ordered" CHECK ("task"."due_end" >= "task"."due_start"),
	CONSTRAINT "task_anchor_whole" CHECK (num_nonnulls("task"."anchor_event_id", "task"."anchor_edge", "task"."anchor_offset_days", "task"."anchor_window_days") in (0, 4))
);
--> statement-breakpoint
ALTER TABLE "log_entry" ADD CONSTRAINT "log_entry_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_area_id_area_id_fk" FOREIGN KEY ("area_id") REFERENCES "public"."area"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_anchor_event_id_event_id_fk" FOREIGN KEY ("anchor_event_id") REFERENCES "public"."event"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "log_entry_task" ON "log_entry" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "task_anchor_event" ON "task" USING btree ("anchor_event_id");--> statement-breakpoint
CREATE INDEX "task_due" ON "task" USING btree ("due_start");