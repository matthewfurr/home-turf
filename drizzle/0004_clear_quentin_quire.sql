CREATE TABLE "area" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"notes" text NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "event" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" text,
	"expected_start" date NOT NULL,
	"expected_end" date NOT NULL,
	"actual_start" date,
	"actual_end" date,
	"year" integer,
	CONSTRAINT "event_kind_year" UNIQUE("kind","year")
);
--> statement-breakpoint
ALTER TABLE "event" ADD CONSTRAINT "event_subject_id_area_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."area"("id") ON DELETE no action ON UPDATE no action;