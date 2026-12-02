# Web app

The browser app for teachers and students, built with Vite and React. It has no server of its own. Every screen calls the API in [`apps/api`](../api/README.md).

## Run it

Run these commands from the repository root. Start the API first.

```sh
bun run dev:api   # the API, on port 3000
bun run dev:web   # the web app, on port 5173
bun test apps/web # the tests for the pure helpers
```

`bun run build:web` writes the production build to `apps/web/dist`.

## Settings

| Name | Default | What it sets |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:3000` | The address of the API |

Vite puts every setting that starts with `VITE_` into the code that ships to the browser. Never put a secret in one.

## Pages

The whole route is after the `#` in the address. A browser never sends that part to a server, so the teacher's link token stays out of every access log. `src/router.ts` reads the route, and `src/main.tsx` picks the screen.

| Address | Screen | File |
| --- | --- | --- |
| `#/` | The landing page | `src/Landing.tsx` |
| `#/t/<token>` | The teacher's assignments | `src/teacher/Home.tsx` |
| `#/t/<token>/new` | A new assignment | `src/teacher/Editor.tsx` |
| `#/t/<token>/a/<id>` | Edit an assignment | `src/teacher/Editor.tsx` |
| `#/t/<token>/a/<id>/share` | Choose how students join, then show the join code | `src/teacher/Share.tsx` |
| `#/t/<token>/a/<id>/report` | The live report | `src/teacher/Report.tsx` |
| `#/j` and `#/j/<code>` | A student joins with the code | `src/student/Join.tsx` |
| `#/s/<studentId>` | A student works through the problems | `src/student/Work.tsx` |

A teacher has no account. The token in the address is the key to their assignments. A student has no account either. The student id in the address is the key to their work.

## Where things are

| Path | What |
| --- | --- |
| `src/main.tsx` | Starts React and picks the screen for the route |
| `src/router.ts` | Reads the route and builds every link |
| `src/api.ts` | `call` makes one API request. `follow` holds a connection open for live events |
| `src/Alert.tsx` | The one-sentence error message that every screen uses |
| `src/teacher/` | The screens a teacher sees |
| `src/student/` | The screens a student sees |
| `src/styles/` | One stylesheet for each area. `index.css` imports them in the order the cascade needs |

### `src/teacher/`

| File | What |
| --- | --- |
| `Home.tsx` | The list of assignments |
| `Editor.tsx`, `ProblemEditor.tsx` | Write an assignment: a title, then problems with answers and rubrics |
| `WriteWithAi.tsx` | Ask the API to write the problems from a topic or from the teacher's own problems |
| `draft.ts` | The editor's state and the checks that run before a save. Pure |
| `Share.tsx`, `HowToJoin.tsx`, `Lobby.tsx` | Publish an assignment, then show the join code and the students as they arrive |
| `class-names.ts` | Turns pasted text into a class list. Pure |
| `Report.tsx`, `Grid.tsx` | The live report: the grid of scores, where the class got stuck, and who needs a check-in |
| `report.ts` | The numbers on the report: totals, averages, and cell colors. Pure |
| `Review.tsx` | One student's work on one problem, where the teacher can set the score, regrade, or reset |
| `loading.ts` | `useAssignment` and `useRoster`, which read an assignment and its students |
| `TopBar.tsx`, `Footer.tsx` | The top and bottom of every teacher page |

### `src/student/`

| File | What |
| --- | --- |
| `Join.tsx`, `JoinSteps.tsx` | Type the code, then pick or type a name |
| `Work.tsx` | One problem and one whiteboard at a time, then submit |
| `Finished.tsx` | Every score and the total, after the last problem is handed in |
| `Whiteboard.tsx` | The drawing tools: pen, eraser, text, undo, and clear |
| `whiteboard.ts` | Draws the marks on a canvas and makes the PNG that is submitted |
| `useBoards.ts` | Holds each problem's whiteboard, keeps it in the browser, and saves it as a draft |
| `kept-boards.ts` | Chooses between the browser's copy of a whiteboard and the API's. Pure |
| `browser-store.ts` | Reads and writes the browser's copies |
| `useScores.ts` | Holds the student's scores and updates them from the live connection |
| `progress.ts` | Which problem is next, and the total. Pure |

## How the app talks to the API

The API is defined once, in [`packages/shared/src/api.ts`](../../packages/shared/src/api.ts). `src/api.ts` builds a typed client from that definition, so a call to an endpoint that does not exist fails the type check.

- `call(key, use)` makes one request and returns the outcome as a value, either `Success` or `Failure`. It never throws. `key` is the teacher's token or the student's id.
- `follow(key, open, onEvent)` holds a connection open and passes each event to `onEvent`. If the connection drops, `follow` opens it again. The server starts every connection with the current state, so no event is lost.

A student's whiteboard is kept in the browser 300 ms after each change, so a reload loses nothing. It is saved to the API at most every ten seconds, one save at a time, and at once when the page is hidden or closed, so the same student on another device gets it back. When the page opens, the browser's copy is used only if the API's copy has not changed since the browser last saw it.

## Code rules that shape the screens

The linter does not allow ternaries. A screen that shows one of several things uses a small component with early returns, such as `Alert` or `SaveStatus`.

The tests cover the pure helpers. No test renders a screen, so check a screen change in the browser.
