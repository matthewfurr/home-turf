CREATE TABLE "yard" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"place_name" text NOT NULL,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"time_zone" text NOT NULL,
	"hardiness_zone" text NOT NULL,
	"last_spring_frost" text NOT NULL,
	"first_fall_frost" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "yard_single_row" CHECK ("yard"."id" = 1)
);
