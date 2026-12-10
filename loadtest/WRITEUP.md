# Can the grading path take a testing day?

**Yes, for 1,000 students working in the same window. I would ship it at that size.** Past about twice that, it needs the changes in the plan below.

## What it handles as it stands

The deployed app on Render: a 2 CPU Postgres, two API instances and one grading worker, each on 1 CPU. All of the numbers below were measured on the public address, with 1,020 simulated students (34 classes of 30) that do what the web app does.

| Load | Saved and graded | Lost | Submit to score, 95% within | Result file |
| --- | --- | --- | --- | --- |
| A testing day: 8 problems each, 8,160 submissions in about 15 minutes | 8,160 of 8,160 | 0 | 2.6 s | `11-day-new-code-2-api` |
| The worst case: all 1,020 hand in inside 10 seconds | 1,020 of 1,020 | 0 | 4.0 s | `12-burst-new-code-2-api` |
| The worst case, graded by the real model | 1,020 of 1,020 saved, 7 could not be graded | 0 | 4.1 s | `20-burst-real-model-longer-retries` |
| A short day with a misbehaving model (20% rate limited, 5% never answer, 20% three times slower) | 3,060 of 3,060 saved, 86 could not be graded | 0 | 6.3 s | `13-faults-short-day` |
| The worst case with the same misbehaving model | 1,020 of 1,020 saved, 33 could not be graded | 0 | 12.8 s | `14-faults-burst` |

The bar I set before running: 95% of scores reach the student within 5 seconds of Submit, and no confirmed submission is ever lost. The day and the worst case both pass. No run lost a submission, including the ones made to fail.

- **Work the model could not grade is not lost.** After four tries the student is told, and the teacher sees it on the report and can score it by hand.
- **The real model's provider limits the rate of calls, and the worker now waits for it.** With a whiteboard picture of real size, a worst case reached the provider fast enough to get "429: rate limit exceeded", and 134 of 1,020 could not be graded (`19-burst-real-model-short-retries`). The worker was retrying twice, 0.2 s apart. It now retries three times, waiting 1, 2 and 4 seconds, and the same run graded 1,013, with 95% of scores inside 4.1 s. The last 7 need a cap on the rate of calls, which is in the plan below.
- **Room to spare on the day:** API CPU peaked at 0.64, and at 0.83 of one CPU when a single instance carried the same day (`9-day-new-code-1-api`). The database peaked at 0.48 of its 2 CPUs.

## How it got here

The first day run failed badly, and each fix came from a measurement.

| Setup | Saved | Submit to score, 95% within |
| --- | --- | --- |
| 0.1 CPU database, one API, a whiteboard save every 3 seconds (`4-day`) | 5,552 of 8,160 | 22.2 s |
| 2 CPU database (`5-day-2cpu-db`) | 8,160 | 5.8 s |
| The same hardware, less work for each request (`9-day-new-code-1-api`) | 8,160 | 2.8 s |
| A second API instance (`11-day-new-code-2-api`) | 8,160 | 2.6 s |

"Less work for each request" was three changes, taken from how Figma, tldraw and Google Docs save: the whiteboard is kept in the browser first and sent to the server every 10 seconds, a save makes one database query where it made three, and only failed requests are logged. That halved the delay without adding hardware. The second API instance matters for the worst case: on one instance 95% of scores took 11.5 s (`10-burst-new-code-1-api`), on two 4.0 s.

## Limits of this evidence

- **One run for each setup**, so I do not know the spread between runs.
- **All the load came from one laptop.** In the first real-model run (`16-burst-real-model`) the picture was 67 KB, where a real whiteboard is about 25 KB, and the laptop's upload speed set the pace. That run never reached the provider's limit. Runs 19 and 20 use a 28 KB picture.
- **Every real-model call was the same picture**, so the provider may answer a repeat faster than it answers real work. The calls were billed (about $0.09 for about 1,500 in run 16). The day and fault timings above use the simulated model.
- **I know the provider's rate limit exists, not its exact size.** 400 calls sent at once got 70 refusals, 120 got none, and it sends no "retry after". One run each, before and after the fix.
- **A worker deploy used to delay work by a minute, and one trial says it no longer does.** After worker deploys, 27 scores (19 in `13-faults-short-day`, 8 in `15-trial-faults-off`) came 60 to 70 seconds late, because a stopping worker dropped what it held. The worker now finishes what it holds before it stops. A trial with a worker deploy in the middle graded 2,520 of 2,520 with the slowest score at 4.4 s (`18-worker-redeploy-after-fix`). That is one run of a fault that depends on timing.
- **One score in the day run took 18 s** with no error logged. I did not find the cause.

## Taking it further

"Students" here means students working in the same 15 minutes, the worst case for each size. The 10,000 row extends measured numbers. The rows after it are a design, not a measurement, and each step is checked with this same load test before it ships.

| Students | What breaks first | What I would do |
| --- | --- | --- |
| **1,000** | Nothing measured | Ship. The two things the runs showed are fixed: a stopping worker finishes what it holds, and migrations run as one deploy step so two API instances cannot collide. |
| **10,000** | API CPU (about 0.8 of a CPU for each 1,000 students), then database CPU (about 0.5), then the provider's rate limit | About 12 API instances, 4 workers (they already share the queue safely), an 8 CPU database with a connection pooler in front. Measure the provider's rate limit and cap the rate of calls below it, since it sends no "retry after". Run the load test from several machines. About $5 of model calls a day by my estimate. |
| **100,000** | One Postgres: about 10,000 whiteboard saves a second, a queue in a table, and every API instance listening to it for live scores | Take the three hot paths off Postgres. Whiteboard drafts go to a key-value store, or stay in the browser until Submit. Submissions go on a real queue, with workers scaled on its depth. Live scores go through a pub/sub service. Images upload straight to the object store. Postgres keeps what must be exact: assignments, submissions, scores. |
| **1,000,000** | The model: 8 million grades a day, and a spike no single provider key will take | Classes share no data, so split by school into regional copies of the 100,000 design. Reserve model capacity, or host the model. Under a spike, keep the promise that matters: the work is saved at once and the student moves on, and the score may arrive a minute later. |
