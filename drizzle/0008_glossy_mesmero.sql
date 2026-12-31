CREATE TABLE "catalog_entry" (
	"kind" text NOT NULL,
	"slug" text NOT NULL,
	"origin" text NOT NULL,
	"data" jsonb NOT NULL,
	"content_hash" text NOT NULL,
	"retired_at" timestamp with time zone,
	CONSTRAINT "catalog_entry_kind_slug_pk" PRIMARY KEY("kind","slug")
);
--> statement-breakpoint
CREATE TABLE "catalog_override" (
	"kind" text NOT NULL,
	"slug" text NOT NULL,
	"field" text NOT NULL,
	"value" jsonb NOT NULL,
	"base_hash" text NOT NULL,
	"flagged_at" timestamp with time zone,
	CONSTRAINT "catalog_override_kind_slug_field_pk" PRIMARY KEY("kind","slug","field")
);
--> statement-breakpoint
ALTER TABLE "catalog_override" ADD CONSTRAINT "catalog_override_kind_slug_catalog_entry_kind_slug_fk" FOREIGN KEY ("kind","slug") REFERENCES "public"."catalog_entry"("kind","slug") ON DELETE no action ON UPDATE no action;