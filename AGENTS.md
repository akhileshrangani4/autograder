# autograder: notes for coding agents

A free auto-grader for math teachers. A teacher makes an assignment, students show their work on a whiteboard, a model grades each submission against a rubric, and the teacher gets a live report. This file covers what you need to know before you change it.

## Run and check

Use Bun 1.3.10 (see `.bun-version`). Bun runs the TypeScript source directly, with no build step. Before you open a PR, run what CI runs:

```sh
bun install
bun run check   # lint, typecheck, test
```

`bun run format` fixes formatting and import order.

`bun run eval:pick` rebuilds `eval/samples.json`, the fixed test set for the model test, from the public DrawEduMath dataset. You only need it to change the test set.

## Where things are

| Path | What |
| --- | --- |
| `packages/shared/` | Types and pure helpers used by both the API and the web app |
| `apps/api/` | The Effect HTTP server and the grading worker (arrives in a later PR) |
| `apps/web/` | The Vite and React web app (arrives in a later PR) |
| `loadtest/` | The load test script and its results (arrives in a later PR) |
| `eval/` | The model accuracy test. `samples.json` lists real student work from DrawEduMath with teachers' yes/no answers. The images are not in the repo (non-commercial licence); they are fetched by URL. The script that runs the models arrives in a later PR |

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
- Prefer `if` with early returns over ternaries.
- Return failures as values. Keep `try`/`catch` at the edges of the system.
- Tests say what a user of the code can observe, in plain words.
- Never use em dashes, in code comments, UI copy, docs or commit messages.

## PRs

- One change per PR, kept small. PRs are squash-merged, and the title is a conventional commit (`feat:`, `fix:`, `chore:`, `docs:`).
- When you add a script, a CI step or a new place something lives, update this file in the same PR.
