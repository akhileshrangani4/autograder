# Shared

The code that the API and the web app both use. It has two jobs:

- It defines the API once. The server implements the definition and the web app builds its typed client from it, so the two cannot drift apart.
- It holds the pure helpers that both sides need to agree on, such as how a join code is read.

Nothing here touches the network, the database, or the clock.

## Where things are

| File | What |
| --- | --- |
| `src/api.ts` | Every endpoint: its method, path, payload, reply, and the errors it can return |
| `src/errors.ts` | Every way a request can be refused, each with its HTTP status |
| `src/auth.ts` | How a teacher and a student prove who they are |
| `src/assignment.ts` | An assignment, its problems and rubrics, and the limits a teacher can hit |
| `src/class-list.ts` | A teacher's saved list of student names |
| `src/student.ts` | Joining, submitting, scores, and what the teacher sees of one submission |
| `src/whiteboard.ts` | The marks on a whiteboard and the saved draft of one |
| `src/insights.ts` | Works out the rubric line most of the class missed on each problem |
| `src/join-code.ts` | Reads and formats the six-digit join code |
| `src/index.ts` | The list of everything the package exports |

## Use it

Import from the package name, never from a file inside it.

```ts
import { Api, pointsOf } from "@autograder/shared";
```

## Add an endpoint

1. Add the endpoint to its group in `src/api.ts`. If the endpoint needs a new error, add the error to `src/errors.ts`.
2. Export any new name from `src/index.ts`.
3. Write the handler in `apps/api/src/http/`. The type check fails until every endpoint in a group has a handler.
4. Call the endpoint from the web app through `call` or `follow` in `apps/web/src/api.ts`.

## What students can receive

The shapes in `src/student.ts` decide what leaves the server. `StudentAssignment` has no answer and no rubric, and `StudentScore` has only the score. Keep the correct answer, the rubric breakdown, and the model's output out of every shape a student endpoint returns.
