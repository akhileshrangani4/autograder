CREATE TABLE "class_lists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"teacher_id" uuid NOT NULL,
	"name" text NOT NULL,
	"names" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "class_lists_teacher_id" ON "class_lists" ("teacher_id","created_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "class_lists" ADD CONSTRAINT "class_lists_teacher_id_teachers_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "teachers"("id") ON DELETE CASCADE;