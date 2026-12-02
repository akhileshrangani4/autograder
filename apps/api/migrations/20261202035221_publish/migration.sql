CREATE TABLE "students" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"assignment_id" uuid NOT NULL,
	"name" text NOT NULL,
	"name_key" text NOT NULL,
	"joined_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "students_assignment_id_name_key_unique" UNIQUE("assignment_id","name_key")
);
--> statement-breakpoint
ALTER TABLE "assignments" ADD COLUMN "join_code" text;--> statement-breakpoint
ALTER TABLE "assignments" ADD COLUMN "join_mode" text;--> statement-breakpoint
ALTER TABLE "assignments" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_join_code_key" UNIQUE("join_code");--> statement-breakpoint
ALTER TABLE "students" ADD CONSTRAINT "students_assignment_id_assignments_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "assignments"("id") ON DELETE CASCADE;