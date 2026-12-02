# Load test

A script that puts a testing-day load on a running API and reports how the grading path held up. It costs nothing to run: the work is graded by the simulated model, which answers in the time the real model takes.

Each simulated student does what the web app does. They join with the class code, hold the live connection open, save their whiteboard while they work, hand in each problem, and move on without waiting for the score.

## Run it

The API must have `LOAD_TEST_KEY` set. Give the script the same key and the address of the API.

```sh
# A quick check: one class, three problems, a few seconds on each
LOAD_TEST_KEY=your-key bun run loadtest --url https://your-api --classes 1 --problems 3 --think-min 2 --think-max 5

# A testing day: 34 classes of 30, 8 problems, 20 to 90 seconds on each
LOAD_TEST_KEY=your-key bun run loadtest --url https://your-api

# The worst case: 1,020 students hand in one problem inside 10 seconds
LOAD_TEST_KEY=your-key bun run loadtest --url https://your-api --shape burst
```

Without `--url`, the script uses `http://localhost:3000`. To try it locally, start the API with `LOAD_TEST_KEY` set, and the worker.

A testing day takes about 17 minutes. Keep the computer awake for all of it, because a computer that sleeps stops the students and spoils the numbers. On a Mac, put `caffeinate -is` before the command.

## Options

| Option | Default | What it sets |
| --- | --- | --- |
| `--shape` | `day` | `day` is a testing day. `burst` is everyone at once |
| `--classes` | `34` | How many classes |
| `--class-size` | `30` | Students in each class, 200 at most |
| `--problems` | `8` | Problems in each assignment. `burst` always uses 1 |
| `--start-window` | `300` | `day`: classes start inside this many seconds |
| `--think-min`, `--think-max` | `20`, `90` | `day`: seconds a student spends on a problem |
| `--burst-window` | `10` | `burst`: everyone hands in inside this many seconds |
| `--draft-every` | `10` | Seconds between saves of an unfinished whiteboard, after the first one. The web app saves every 10. `0` turns the saves off |
| `--grace` | `120` | Seconds to wait at the end for scores that have not shown |
| `--seed` | `1` | The same seed gives the same run |
| `--label` | The shape | The start of the results file name |
| `--real-model` | Off | Uses ordinary teachers, so the real model grades the work. This costs money |
| `--image` | None | A whiteboard PNG to hand in. `--real-model` needs one. Keep it near the size of a real whiteboard (about 25 KB), or the upload speed of your computer sets the pace |

## What it reports

```
Submissions sent      1020
Saved by the API      1020   (not saved: 0, retries: 0)
Graded                1020   (could not grade: 0)
Lost                  0
Score never shown     0
Save                p50 0.00 s   p95 0.01 s   p99 0.01 s   max 0.02 s
Submit to score     p50 1.48 s   p95 2.97 s   p99 4.13 s   max 4.84 s
Most waiting at once  91 queued, 100 being graded
```

- **Save** is how long the API took to confirm that the work was stored.
- **Submit to score** is from the moment the student sends the work to the moment the score shows on their live connection.
- **Lost** counts work the API confirmed that never finished. After the run, the script reads every class's report as the teacher and checks each submission. If the report cannot be read for a submission, a final score on the student's connection also counts as finished. This number must be 0, and the script exits with code 2 if it is not.
- **Score never shown** counts work that was graded on the server but did not show on the student's connection before the grace time ended.
- **Most waiting at once** comes from `GET /load-test/stats`, read once a second.

The full record goes to `loadtest/results/`: the settings, the summary, every reading of the waiting work, and one line for each submission.

## Make the model misbehave

Set these on the worker, each a share of calls from 0 to 1, and run the script again. After the worker restarts, wait two minutes before the run: the old worker keeps taking work until the host stops it.

- `LOAD_TEST_RATE_LIMITED`: the model answers "too many requests".
- `LOAD_TEST_TIMED_OUT`: the model never answers.
- `LOAD_TEST_SLOW`: the model answers three times slower.

## Where things are

| File | What |
| --- | --- |
| `src/run.ts` | Reads the options, opens the classes, runs the students, checks the result, and saves it |
| `src/plan.ts` | When each student joins and hands in each problem. Pure |
| `src/student.ts` | One simulated student |
| `src/summary.ts` | Turns what was recorded into the numbers above. Pure |
| `src/http.ts` | The HTTP calls and the live connection |
| `results/` | The saved runs against the deployed app |
| `WRITEUP.md` | What the runs showed, and the plan for more students |

## Limits of the script itself

One laptop holds 1,020 students without trouble. The script raises Bun's limit on open requests, because every student holds a connection open. Past a few thousand students, check the machine's limit on open files (`ulimit -n`) and its network before blaming the API.
