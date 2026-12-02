ALTER TABLE "school"."staff" ADD COLUMN "current" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "school"."staff" ADD COLUMN "left_on" date;--> statement-breakpoint
ALTER TABLE "school"."staff" ADD COLUMN "job_title" text;--> statement-breakpoint
ALTER TABLE "school"."staff" ADD COLUMN "staff_type" text;--> statement-breakpoint
ALTER TABLE "school"."staff" ADD COLUMN "is_supply" boolean DEFAULT false NOT NULL;