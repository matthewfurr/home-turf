CREATE TABLE "soil_reading" (
	"date" date NOT NULL,
	"depth_cm" integer NOT NULL,
	"source" text NOT NULL,
	"mean_c" double precision NOT NULL,
	"min_c" double precision NOT NULL,
	"max_c" double precision NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "soil_reading_date_depth_cm_source_pk" PRIMARY KEY("date","depth_cm","source")
);
