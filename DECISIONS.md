# Decisions

The calls I made where the brief left room, why I made them, and what I left out. The load test has its own page: [loadtest/WRITEUP.md](loadtest/WRITEUP.md).

## What I built, and what I cut

The slice is one loop done well: a teacher makes an assignment in under two minutes, a class works through it on whiteboards, every submission gets a score, and the teacher watches a live report and can correct any grade.

| Left out | Why |
| --- | --- |
| Teacher accounts | The brief says they are not needed. The teacher's link is their key. |
| Worksheet upload (photo or PDF into problems) | Typing problems, or asking the AI for them from a topic, already gets a first assignment made fast. Upload was the first extra on my list and I did not reach it. |
| A link that gives another teacher their own copy of an assignment | The second extra on my list. It is the cheapest way to spread from teacher to teacher, so I would build it next. |
| Feedback to students on their steps | Students see a score only. A cheap model that explains a wrong step wrongly does more harm than a score the teacher can correct. |
| Editing an assignment after the first submission | Changing a rubric would change scores students have already seen. |
| Browser tests | The load test already drives the whole deployed path. Unit tests cover the scoring rules, and API tests run against a real Postgres. |

## Product

- **Students see their score and nothing else.** Never the answer, the rubric, or what the model said. This is a rule in the code, not a setting.
- **The teacher can correct any grade.** A cheap model will sometimes be wrong. Override, regrade and "let the student try again" are what make its grades safe to use. This was in the first slice for that reason.
- **Unsure grades are marked, not hidden.** A grade the model was unsure of still shows its score, and the report marks it for the teacher to check.
- **One attempt at each problem.** A score with free retries invites guessing, and every retry is a model call. The teacher can reopen a problem for a student.
- **A rubric for each problem, with points for steps.** The AI writes it with the problem and the teacher can edit every line. Each rubric line is one yes or no question to the model, so partial credit follows from the work shown.
- **No sign-up for anyone.** A teacher's secret link opens all their assignments on any device. A student joins with a six-digit code and their name, and the same pair brings their work back on another device. The cost: a student who knows a classmate's name can open their work. The app asks "Continue as Maya?" first, and I judged that enough for a classroom tool with no accounts.
- **Two ways to join.** The teacher pastes a class list and students pick their name, or students type a name. A list keeps junk names out. Typing is the fastest start.
- **The report says what to do next.** It shows the class average for each problem, the step most students missed, and the students who need a check-in. The link to Goblins sits beside the missed step, where a teacher sees the problem Goblins solves.
- **A student is never stuck.** Submit returns at once and the score arrives later. If the model fails for good, the student is told their teacher will grade it, and the report marks it.

## The grading model

I tested four models on 30 real photos of student work from the DrawEduMath dataset, with 60 yes or no questions that teachers had already answered.

| Model | Agreed with the teacher |
| --- | --- |
| `liquid/d1.3-ultra` | 77% |
| `liquid/d1-ultra` | 65% |
| `gemini-3.1-flash-lite` | 63% |
| `jev-1.14` | 23%, with 19 of 30 calls failing |

- **The grader is `liquid/d1.3-ultra`.** It is a decision model: it returns a probability for each question, not prose. That gives a typed answer with nothing to parse, a measure of doubt for the review mark, and about $0.60 for 10,000 grades.
- **77% is not good enough to grade unchecked.** Those questions are about fine visual detail and are harder than a rubric line, and it was one run. I did not measure accuracy on this app's own rubrics. That is the largest gap in this submission, and it is why the teacher's correction tools are in the first slice.
- **Gemini writes, the decision model judges.** Gemini 3.1 Flash Lite writes problems and rubrics, and a one-line note on a student's work. The note is written only when the teacher opens that work, so a submission costs one cheap call.
- **The model test is not in this repository.** The dataset's licence does not allow its images to be shared for commercial use.

## Architecture

- **Effect on Bun, with Postgres.** Goblins builds in Effect. One definition of the API is shared by the server, the web app and the load test.
- **Postgres is also the queue.** A submission is a row, and a worker takes rows with `FOR UPDATE SKIP LOCKED`. Saving the work and putting it in line are then one write, so no submission can be saved but never queued. It is one fewer service to run. It stops being enough near 100,000 students, and the writeup says what replaces it.
- **The worker is a separate service.** A slow model cannot slow down saving work, and workers scale alone.
- **Scores are pushed, not polled.** Postgres tells the API about each change and the API sends it down connections the browsers hold open. A reconnect gets the current state first, so a score cannot be missed.
- **A submission is graded once.** One submission for each student and problem is enforced by the database. A worker that died holding work has it taken back once, after a minute. The second time it is marked failed, so one bad submission cannot loop forever.
- **Images go to object storage (Cloudflare R2), not Postgres.** The browser sends the image to the API, which stores it. That is one request, and simple to make safe against a double submit. Uploading straight to storage is in the scale plan.
- **The whiteboard is kept in the browser first.** It is saved to the server at the first stroke, every ten seconds, and when the student leaves the page. The first design saved every change, and the load test showed those saves were most of the traffic.
- **Every query goes through Drizzle's query builder.** A lint rule blocks inline SQL.
- **Hosting is Render, in US East.** The servers are always on. I ruled Vercel out because, as I read its terms, load testing needs its Enterprise plan. The web app is static files.

## The load test

- **My own script, not a load-testing tool.** Only a client that holds the live connection can time what matters: from pressing Submit to the score showing.
- **A simulated model, on the real deployment.** A teacher made with a secret key gets a stand-in model that answers in the time the real one took over 30 calls. The test then uses the same servers, database and queue that real classes use, at no model cost. Real classes can never get the stand-in.
- **The bar was set before the first run.** 1,000 students in the same window, 95% of scores within 5 seconds of Submit, and nothing lost.
- **I fixed the design before adding servers.** The first run failed. A bigger database fixed the worst of it, and then cutting the work in each request did as much as a second API instance.

## Known gaps

- **Grading accuracy on this app's rubrics is unmeasured.** See the grading model above.
- **The limit on AI writing is counted in memory on each API instance.** With two instances, a caller can get about twice the 20 an hour I intended.
- **A reset the student's browser misses.** If a browser is offline while the teacher resets a problem, it shows the old score until it reloads.
- **The roster is polled every three seconds.** Grades are live, but the list of who has joined is not.
- **`submissions` has no index on its state.** The worker's query for waiting work will slow as the table grows.
