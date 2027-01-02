CREATE TABLE "finding_choice" (
	"id" text PRIMARY KEY NOT NULL,
	"item_id" text NOT NULL,
	"rule_key" text NOT NULL,
	"subject" text NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" text,
	"actor_name" text NOT NULL,
	"decided_at" timestamp with time zone NOT NULL,
	CONSTRAINT "finding_choice_item_rule_subject" UNIQUE("item_id","rule_key","subject")
);
--> statement-breakpoint
CREATE TABLE "occurrence" (
	"id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"step_id" text NOT NULL,
	"number" integer DEFAULT 1 NOT NULL,
	"expected_on" date NOT NULL,
	"due_start" date NOT NULL,
	"due_end" date NOT NULL,
	"baseline_expected_on" date NOT NULL,
	"baseline_start" date NOT NULL,
	"baseline_end" date NOT NULL,
	"basis" jsonb NOT NULL,
	"state" text NOT NULL,
	"closed_on" date,
	"task_id" text,
	CONSTRAINT "occurrence_task_id_unique" UNIQUE("task_id"),
	CONSTRAINT "occurrence_run_step_number" UNIQUE("run_id","step_id","number")
);
--> statement-breakpoint
CREATE TABLE "occurrence_line" (
	"id" text PRIMARY KEY NOT NULL,
	"occurrence_id" text NOT NULL,
	"item_id" text NOT NULL,
	"subject" text NOT NULL,
	"position" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"state" text NOT NULL,
	"done_on" date,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"findings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"left_out" boolean DEFAULT false NOT NULL,
	"facts" jsonb,
	CONSTRAINT "occurrence_line_item_subject" UNIQUE("occurrence_id","item_id","subject")
);
--> statement-breakpoint
CREATE TABLE "program" (
	"id" text PRIMARY KEY NOT NULL,
	"module" text NOT NULL,
	"name" text NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" text,
	"created_at" timestamp with time zone NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "program_item" (
	"id" text PRIMARY KEY NOT NULL,
	"step_id" text NOT NULL,
	"position" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"removed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "program_run" (
	"id" text PRIMARY KEY NOT NULL,
	"program_id" text NOT NULL,
	"season" integer NOT NULL,
	CONSTRAINT "program_run_season" UNIQUE("program_id","season")
);
--> statement-breakpoint
CREATE TABLE "program_step" (
	"id" text PRIMARY KEY NOT NULL,
	"program_id" text NOT NULL,
	"position" integer NOT NULL,
	"title" text NOT NULL,
	"trigger" jsonb NOT NULL,
	"notes" text NOT NULL,
	"removed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "finding_choice" ADD CONSTRAINT "finding_choice_item_id_program_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."program_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "occurrence" ADD CONSTRAINT "occurrence_run_id_program_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."program_run"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "occurrence" ADD CONSTRAINT "occurrence_step_id_program_step_id_fk" FOREIGN KEY ("step_id") REFERENCES "public"."program_step"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "occurrence" ADD CONSTRAINT "occurrence_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "occurrence_line" ADD CONSTRAINT "occurrence_line_occurrence_id_occurrence_id_fk" FOREIGN KEY ("occurrence_id") REFERENCES "public"."occurrence"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "occurrence_line" ADD CONSTRAINT "occurrence_line_item_id_program_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."program_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program" ADD CONSTRAINT "program_subject_id_area_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."area"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_item" ADD CONSTRAINT "program_item_step_id_program_step_id_fk" FOREIGN KEY ("step_id") REFERENCES "public"."program_step"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_run" ADD CONSTRAINT "program_run_program_id_program_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."program"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_step" ADD CONSTRAINT "program_step_program_id_program_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."program"("id") ON DELETE no action ON UPDATE no action;