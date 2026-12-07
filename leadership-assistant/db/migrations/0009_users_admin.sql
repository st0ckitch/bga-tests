CREATE TABLE "admin_changes" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"admin_email" text NOT NULL,
	"user_email" text NOT NULL,
	"action" text NOT NULL,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_users" ADD COLUMN "blocked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app_users" ADD COLUMN "blocked_by" text;--> statement-breakpoint
CREATE INDEX "admin_changes_at_idx" ON "admin_changes" USING btree ("at");--> statement-breakpoint
CREATE INDEX "admin_changes_user_idx" ON "admin_changes" USING btree ("user_email","at");