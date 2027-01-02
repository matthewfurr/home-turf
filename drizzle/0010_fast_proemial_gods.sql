CREATE TABLE "agro_sample" (
	"at" timestamp with time zone PRIMARY KEY NOT NULL,
	"t10_c" double precision NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agromonitoring" (
	"id" integer PRIMARY KEY NOT NULL,
	"api_key" text NOT NULL,
	"polygon_id" text,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agromonitoring_single_row" CHECK ("agromonitoring"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "rain_reading" (
	"date" date NOT NULL,
	"source" text NOT NULL,
	"total_mm" double precision NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "rain_reading_date_source_pk" PRIMARY KEY("date","source")
);
--> statement-breakpoint
ALTER TABLE "event" DROP CONSTRAINT "event_kind_year";--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "series" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "watch" jsonb;--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "actual_by" text;--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "expected_by" text;--> statement-breakpoint
ALTER TABLE "event" ADD CONSTRAINT "event_series_year" UNIQUE("kind","series","year");