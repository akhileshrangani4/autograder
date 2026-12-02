# API

This folder holds two programs that share one Postgres database:

- The HTTP server, which the web app calls.
- The grading worker, which sends each submission to the model and saves the score.

The definition of every endpoint is in [`packages/shared/src/api.ts`](../../packages/shared/src/api.ts). The server implements that definition, and the web app builds its typed client from it.

## Run it

Run these commands from the repository root.

```sh
bun run db:up        # local Postgres in Docker, on port 5433
bun run dev:api      # the HTTP server, on port 3000
bun run dev:worker   # the grading worker, which needs OPENROUTER_API_KEY
bun test apps/api    # the tests, which need the local Postgres
```

The server runs every migration when it starts, so a new database needs no setup. The deployed app has two servers, and two that migrate at the same moment can collide, so each deploy first runs `bun apps/api/src/migrate-main.ts` once (`preDeployCommand` in `render.yaml`). The servers then find nothing left to change. The worker never runs migrations. On a new database, start the server first. A worker that starts early logs a warning and tries again until the tables are there.

## Settings

Both programs read their settings from the environment.

| Name | Default | Read by | What it sets |
| --- | --- | --- | --- |
| `DATABASE_URL` | The local Postgres on port 5433 | Server and worker | The database to use |
| `PORT` | `3000` | Server | The port to listen on |
| `WEB_ORIGIN` | `http://localhost:5173` | Server | The one browser address that can call the API |
| `IMAGE_DIR` | `.data/images` | Server and worker | The folder that holds the whiteboard images |
| `R2_BUCKET`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | None | Server and worker | A Cloudflare R2 bucket for the whiteboard images. With `R2_BUCKET` set, the bucket is used and `IMAGE_DIR` is not |
| `OPENROUTER_API_KEY` | None | Server and worker | The key for the models |
| `LOAD_TEST_KEY` | None | Server | The key a load test sends. Without it, no key is accepted |
| `LOAD_TEST_RATE_LIMITED`, `LOAD_TEST_TIMED_OUT`, `LOAD_TEST_SLOW` | `0` | Worker | The share of simulated model calls, from 0 to 1, that are rate limited, never answer, or answer three times slower |

The worker does not start without `OPENROUTER_API_KEY`. The server starts without the key, and then the two endpoints that call a model answer 502.

## Where things are

| Path | What |
| --- | --- |
| `src/main.ts` | Starts the HTTP server |
| `src/worker-main.ts` | Starts the grading worker |
| `src/routes.ts` | Joins the endpoint groups to the services they need, and sets the CORS rule |
| `src/http/` | One file for each group of endpoints, and the helpers only they use |
| `src/grading/` | The worker, the call to the model, and the scoring rule |
| `src/data/` | Everything that is stored or passed between processes |
| `migrations/` | Generated from `src/data/schema.ts`. Never edit these files by hand |

### `src/http/`

| File | Endpoints | Who can call them |
| --- | --- | --- |
| `system.ts` | `GET /health` | Anyone |
| `teachers.ts` | `POST /teachers`, `GET /teacher` | Anyone can create a teacher. The rest needs the teacher's token |
| `assignments.ts` | `/assignments`: write, publish, class roster, live grades, insights | The teacher who owns the assignment |
| `class-lists.ts` | `/class-lists` | The teacher who owns the list |
| `review.ts` | `/assignments/:id/submissions/:submissionId`: open, score, note, regrade, reset | The teacher who owns the assignment |
| `join.ts` | `/join/:code` | Anyone with the join code |
| `students.ts` | `/student`: the problems, drafts, submit, live scores | The student |
| `load-test.ts` | `GET /load-test/stats`: how many submissions are waiting and being graded | A caller with the load-test key |

A teacher sends their link token as a bearer token. The database stores only a hash of the token (`teacher-token.ts`). A student sends their student id as a bearer token. The server reads a student from the database once and then remembers them in memory, because a student's name and assignment never change.

`request-log.ts` logs a request only when it fails. A class saves a whiteboard every few seconds for each student, so a line for every request costs more than it tells.

`writer.ts` calls `google/gemini-3.1-flash-lite` to write problems for a teacher and to write the one-line note on a student's work. `hourly-limit.ts` limits how often one address can ask for written problems.

### `src/grading/`

| File | What |
| --- | --- |
| `worker.ts` | Claims queued submissions, grades them, and saves each grade once |
| `grader.ts` | The call to `liquid/d1.3-ultra`, which returns a probability for each rubric line |
| `scoring.ts` | Turns the probabilities into a score. This file is pure |
| `simulated-model.ts` | How long a simulated model call takes and how it fails. This file is pure |

### `src/data/`

| File | What |
| --- | --- |
| `schema.ts` | Every table, defined with Drizzle |
| `database.ts` | The database connection. The server's copy runs the migrations before anything can query |
| `image-store.ts` | Where the whiteboard images are kept: a local folder, or a Cloudflare R2 bucket on the deployed app |
| `changes.ts` | Sends each submission change, and each change to who is in a class, between processes with Postgres `NOTIFY` |
| `live.ts` | Turns those changes into the streams that the report, the share page and the student's page hold open |

## How a submission is graded

1. The student submits. `http/students.ts` stores the image, saves the submission as `queued`, and announces the change. The student gets an answer at once.
2. The announcement wakes the worker. The worker claims the submission, which moves it to `grading`. A submission that another worker is claiming is skipped, so no two workers grade the same one.
3. `grading/grader.ts` asks the model whether the work meets each rubric line. A call can take 4 seconds at most. The worker retries a failed call three times if the failure could pass, such as a rate limit. It waits 1 second before the first retry and twice as long before each later one.
4. `grading/scoring.ts` adds the points of every rubric line with a probability of 0.5 or more. A probability between 0.35 and 0.65 marks the grade for the teacher to check.
5. The worker saves the grade only if it still holds the claim, then announces the change. `data/live.ts` passes the change to the open connections. The student gets the score and nothing else. The teacher's report gets the score and the check mark.

A blank submission scores 0 at once and never reaches the model.

If the model cannot grade a submission, the submission becomes `failed`. The student is told that the teacher will grade it, and the teacher can score it by hand or send it to be graded again.

A worker that is told to stop, as in a deploy, takes no more work and has 25 seconds to finish what it holds. If a worker dies while it holds a submission, another worker puts the submission back in line after 60 seconds. A submission goes back in line once. The second time, it becomes `failed`.

## Load tests

A load test must not spend money on the model, so it runs against a simulated model on the same deployment.

1. The load test sends `LOAD_TEST_KEY` in the `x-load-test-key` header when it creates a teacher. That teacher is marked as a load-test teacher. A wrong key is refused, and no teacher is made.
2. The worker reads the mark with each submission. `grading/grader.ts` sends marked work to the simulated model and all other work to the real model.
3. The simulated model answers in the time the real model took over 30 measured calls: half within 0.8 seconds, the slowest in 3.9 seconds. It says about two rubric lines in three are met. The three `LOAD_TEST_` settings make it fail on purpose.
4. `GET /load-test/stats`, with the same header, returns the number of submissions that are `queued` and `grading`.

A teacher made without the key can never be marked, so a real class always gets the real model.

## Tests

The tests call the real handlers in this process and use the real Postgres. Every test file starts from `src/testing.ts`, which serves the routes to that file and holds the setup steps the tests share. A fake stands in for each model, so the tests never need `OPENROUTER_API_KEY`.

## Change a table

1. Edit `src/data/schema.ts`.
2. Run `bun run db:generate` from the repository root.
3. Commit the new folder in `migrations/`.
