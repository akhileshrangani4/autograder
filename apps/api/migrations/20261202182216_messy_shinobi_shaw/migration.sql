CREATE INDEX "drafts_problem_id" ON "drafts" ("problem_id");--> statement-breakpoint
CREATE INDEX "submissions_state_created_at" ON "submissions" ("state","created_at");--> statement-breakpoint
CREATE INDEX "submissions_problem_id" ON "submissions" ("problem_id");