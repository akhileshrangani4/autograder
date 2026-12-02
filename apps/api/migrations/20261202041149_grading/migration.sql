ALTER TABLE "submissions" ADD COLUMN "criteria" jsonb;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "needs_review" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "requeued" boolean DEFAULT false NOT NULL;