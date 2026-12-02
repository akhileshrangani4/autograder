# autograder: notes for coding agents

A free auto-grader for math teachers. A teacher makes an assignment, students show their work on a whiteboard, a model grades each submission against a rubric, and the teacher gets a live report. This file covers what you need to know before you change it.

## Run and check

Use Bun 1.3.10 (see `.bun-version`). Bun runs the TypeScript source directly, with no build step. Before you open a PR, run what CI runs:

```sh
bun install
bun run db:up   # local Postgres in Docker, on port 5433
bun run check   # lint, typecheck, test
```

`bun run format` fixes formatting and import order.

`bun run dev:api` starts the API on port 3000 and restarts it when a file changes. It reads `DATABASE_URL` and `PORT`, and falls back to the local Postgres and 3000. AI writing of problems, and the one-line note on a student's work, need `OPENROUTER_API_KEY`; without it the API still runs and those two endpoints answer 502. Whiteboard images go in the folder named by `IMAGE_DIR`, which falls back to `.data/images` (ignored by git). With `R2_BUCKET` set they go to a Cloudflare R2 bucket instead, as on the deployed app. `bun run db:down` stops the local Postgres.

`bun run dev:web` starts the web app on port 5173. It reads `VITE_API_URL` (default `http://localhost:3000`); anything named `VITE_` ships to the browser, so never put a secret there. The API only answers browsers on the address in `WEB_ORIGIN` (default `http://localhost:5173`). `bun run check` also builds the web app.

`bun run dev:worker` starts the grading worker. It calls the real model, so it needs `OPENROUTER_API_KEY` and will not start without it. Tests never need the key: they run the worker with a fake grader.

The API accepts a load-test key only when `LOAD_TEST_KEY` is set. A teacher created with that key in the `x-load-test-key` header gets the simulated model for every class, at no model cost. See `apps/api/README.md`.

`bun run db:generate` writes a new migration into `apps/api/migrations/` after you change `apps/api/src/data/schema.ts`. Commit the generated files and never edit them.

## Where things are

| Path | What |
| --- | --- |
| `packages/shared/` | Pure helpers, and the definition of every endpoint: `src/api.ts` lists the endpoints, `src/errors.ts` the errors, and `src/auth.ts` the two kinds of caller. The server, the web app and the load test share it. See `packages/shared/README.md` |
| `apps/api/` | The Effect HTTP server and the grading worker. `src/http/` holds one file for each group of endpoints. `src/grading/` holds the worker, the model call, the simulated model for load tests and the scoring rule. `src/data/` holds the tables (`schema.ts`), the image store and the change feed. `migrations/` is generated from the tables and runs when the server starts. `src/main.ts` starts the server, `src/worker-main.ts` starts the worker, and `src/migrate-main.ts` runs the migrations alone before a deploy. See `apps/api/README.md` |
| `apps/web/` | The Vite and React web app. `src/teacher/` and `src/student/` hold the screens for each, and `src/styles/` holds one stylesheet for each area. It calls the API through a typed client built from `packages/shared/src/api.ts`. Routes live after the `#`, so the teacher's link token never reaches a server log. See `apps/web/README.md` |
| `loadtest/` | The load test: `bun run loadtest` runs simulated students against a running API and saves the numbers in `loadtest/results/`. `loadtest/WRITEUP.md` says what the saved runs showed. See `loadtest/README.md` |
| `DECISIONS.md` | The product and design calls, why they were made, and what was left out |
| `render.yaml` | The deployed app on Render: the database, the API, the worker and the static web app. Secrets are set by hand on each service |

## Rules that don't bend

- **Students see their score and nothing else.** Never the correct answer, the rubric breakdown, or anything the model returned.
- **A submission is saved before the API answers.** No submission is ever lost.
- **A submission is graded exactly once.** Sending the same submission again does nothing.
- **A student is never blocked waiting for a grade.** Submit returns at once and the score arrives later.
- **The fake model grades only assignments created with the load-test key.** Real classes always get the real model.
- **Scoring logic is pure.** It takes values and returns values, with no network, database or clock.
- **Secrets stay out of the repo and out of logs.**

## Code style

- Biome and the strict TypeScript settings are the baseline. No `any`, no `!` assertions, no `console` except `console.error`.
- No ternaries. Use `if` with early returns. The linter enforces this.
- No inline SQL, ever. Every query goes through Drizzle's query builder. The linter blocks the SQL template imports.
- Return failures as values. Keep `try`/`catch` at the edges of the system.
- Tests say what a user of the code can observe, in plain words.
- Never use em dashes, in code comments, UI copy, docs or commit messages.

## PRs

- One change per PR, kept small. PRs are squash-merged, and the title is a conventional commit (`feat:`, `fix:`, `chore:`, `docs:`).
- When you add a script, a CI step or a new place something lives, update this file in the same PR.
