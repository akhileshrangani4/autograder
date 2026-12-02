# Autograder

A free auto-grader for math teachers. A teacher writes an assignment, students show their work on a whiteboard, a model grades each submission against the rubric, and the teacher watches the scores arrive in a live report.

**Try it:** https://autograder-web-7x8p.onrender.com

**Watch it:** [a three-minute walkthrough](https://drive.google.com/file/d/1iRwIolPk0occtx-j6tJl6Kyaw90rOT5R/view?usp=sharing)

- [DECISIONS.md](DECISIONS.md): the calls I made, why, and what I left out.
- [loadtest/WRITEUP.md](loadtest/WRITEUP.md): what the grading path handles under a testing-day load, and the plan for more students.

## How a class uses it

1. A teacher opens the site and creates an assignment. There is no sign-up. The link in the address bar is the teacher's key, and it opens their assignments from any device.
2. The teacher writes each problem with its correct answer and a rubric. The AI can write the problems and rubrics from a topic, or from problems the teacher pastes in. The teacher can edit every line.
3. The teacher shares a six-digit join code. Students pick their name from a class list, or type it.
4. Each student solves one problem at a time on a whiteboard. After a student submits a problem, they see their score. They never see the correct answer or the rubric.
5. The report fills in while the class works. It shows every score, the class average, the step most of the class missed, and the students who need a check-in. The teacher can open any piece of work, set its score, send it to be graded again, or let the student try again.
6. The server saves everything, including a whiteboard that a student has not yet submitted. A student who returns with the code and their name finds their work, on any device. An unfinished whiteboard can be up to ten seconds behind on another device.

## How it is built

| Part | What it is | More |
| --- | --- | --- |
| `apps/web` | The browser app, built with Vite and React | [apps/web/README.md](apps/web/README.md) |
| `apps/api` | The HTTP server and the grading worker, built with Effect, on Postgres | [apps/api/README.md](apps/api/README.md) |
| `packages/shared` | The definition of every endpoint, and the pure helpers both sides use | [packages/shared/README.md](packages/shared/README.md) |
| `loadtest` | A script that puts a testing-day load on the grading path, at no model cost | [loadtest/README.md](loadtest/README.md), and the results in [loadtest/WRITEUP.md](loadtest/WRITEUP.md) |

The server and the web app share one definition of the API. A call to an endpoint that does not exist, or a reply with the wrong shape, fails the type check.

A submission takes this path:

1. The student submits. The server saves the whiteboard image and the submission, then answers at once. The student never waits for the model.
2. The grading worker picks the submission up. It asks `liquid/d1.3-ultra`, through OpenRouter, how likely the work is to meet each rubric line.
3. The worker turns those answers into a score and saves it. A grade that was close is marked for the teacher to check.
4. The score reaches the student's page and the teacher's report over connections that both hold open.

[apps/api/README.md](apps/api/README.md) describes each step, and what happens when the model fails or a worker stops.

## Run it locally

You need [Bun](https://bun.sh) 1.3.10 and Docker.

```sh
bun install
bun run db:up        # local Postgres in Docker, on port 5433
bun run dev:api      # the API, on port 3000
bun run dev:worker   # the grading worker
bun run dev:web      # the web app, on port 5173
```

Run the three `dev` commands in separate terminals, then open `http://localhost:5173`.

The worker and the AI writing call models through OpenRouter. Put your key in a file named `.env` at the repository root:

```sh
OPENROUTER_API_KEY=your-key
```

Bun reads `.env` when it starts, and git ignores the file. Without the key, the API still runs. The worker does not start, so submissions wait to be graded and the teacher can score them by hand.

`bun run db:down` stops the local Postgres.

## How it is deployed

[render.yaml](render.yaml) describes the deployed app on Render: a Postgres database, two instances of the API, one grading worker, and the web app as static files. Whiteboard images go to a Cloudflare R2 bucket. A merge to `main` deploys all of it, and each API deploy runs the migrations once before its instances start.

## Check a change

```sh
bun run check   # lint, type check, tests, and the web build
bun run format  # fix formatting and import order
```

CI runs the lint, the type check, and the tests on every pull request. The tests need the local Postgres. They never need the OpenRouter key, because a fake stands in for each model.

## Rules the code keeps

- Students see their score and nothing else.
- A submission is saved before the API answers.
- A submission is graded once. Sending the same submission again changes nothing.
- A student never waits for a grade.
- Scoring logic is pure.
- Secrets stay out of the repository and out of the logs.

[AGENTS.md](AGENTS.md) has the full list, the code style, and the notes for anyone who changes the code.
