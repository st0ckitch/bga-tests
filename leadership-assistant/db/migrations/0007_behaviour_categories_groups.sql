CREATE TABLE "bromcom_behaviour_event_categories" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bromcom_behaviour_event_groups" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sync_run_id" integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX "bromcom_behaviour_event_categories_sync_run_idx" ON "bromcom_behaviour_event_categories" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "bromcom_behaviour_event_groups_sync_run_idx" ON "bromcom_behaviour_event_groups" USING btree ("sync_run_id");