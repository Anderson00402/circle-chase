# Setup: get Circle Chase running

For a person or a coding agent starting from a fresh clone. Every step below was run on a clean
clone of this branch (macOS, Node 26) and worked as written. Once it runs, read `README.md` (what
the tool is and how to use it) and `AGENTS.md` (how to work in the code).

## The quick way: double-click the setup script

In the repository folder, double-click the one for your system:

| System | File |
| --- | --- |
| macOS | `Setup (macOS).command` |
| Windows | `Setup (Windows).bat` |
| Linux | `Setup (Linux).sh` (if the file manager asks, choose "Run" or "Run as a program"; or run `./"Setup (Linux).sh"` in a terminal) |

It does every step below by itself and opens the app in the browser:

1. **Node.js.** It uses the computer's own Node when it is a version the packages accept (22.17 or
   newer 22.x, 24.x, or 26 and later). Otherwise it downloads the official Node 26 from nodejs.org
   (Node 24 on a Linux system where 26 does not run) into `.tools/node` inside this folder,
   checks it against nodejs.org's checksums, and uses that. No admin password, nothing installed
   outside the folder.
2. **Packages.** `npm ci` the first time, and again whenever `package-lock.json` changes.
3. **Database and app.** `scripts/start.mjs` starts the local Convex backend, waits for "Convex
   functions ready!", then starts the app on port 5173 (or the next free port) and opens it.
4. **Demo data, first start only.** When the database is brand new, it loads
   `data/simulated-demo.zip` (6 simulated participants, every case, about 1,000 power-ups, stored
   as bot data) so the Simulate page and the downloads have something to show. It never loads
   over an existing database. `README.md` says how to clear it before a real study.

Leave the window open while using the app. Close it, or press Ctrl+C, to stop both servers.
Double-clicking again later skips what is already done; if it is already running in another
window, it just opens the page. The first run needs internet access (Node, packages, and the
Convex backend download, about 100 MB in all) and takes a few minutes. Later runs work offline.

The rest of this file is the same thing done by hand.

## What you need

- **Node.js 22.17 or newer** (`node -v`). The project sets `engine-strict`, so an older Node makes
  `npm install` fail.
- **npm** (comes with Node).
- Internet access for the first run only: `npm install`, and Convex downloads its local backend
  binary the first time it starts.
- Optional: **Google Chrome** (the browser check scripts drive it through Playwright) and
  **ffmpeg** (only for `scripts/record-cues.mjs`).

No account, API key or `.env` file is needed. The database is a local Convex backend that runs on
this machine with no login.

## Steps

Run everything from the repository root.

```bash
# 1. Install dependencies (a few seconds to a minute)
npm install

# 2. Start the database. Leave this running in its own terminal.
npm run convex
```

Wait for the line `Convex functions ready!`. The first start downloads the backend and creates:

- `.env.local` with `PUBLIC_CONVEX_URL` (normally `http://127.0.0.1:3210`), which the app reads;
- `.convex/` with the local database.

Both are ignored by git. Do not create `.env.local` by hand.

```bash
# 3. In a second terminal: load the simulated demo data (a few seconds). Optional; it replaces
#    everything in the database, so only do it on a new one.
npm run data:import

# 4. In the same second terminal: start the app. Leave it running.
npm run dev
```

Open **http://localhost:5173**. You should see the run console with thirteen case cards.

## Check that it works

- **Run console** `http://localhost:5173/`: pick a case, press Play, then Start. Arrow keys or WASD
  move; P pauses; E ends the run.

Command-line checks:

```bash
npm test         # unit tests: 253 pass (about a minute)
npm run check    # type check: 0 errors
npm run e2e      # end-to-end checks in headless Chrome; needs both servers running, takes
                 # several minutes, adds simulated play to the database and deletes nothing
```

## If something goes wrong

| Symptom | Cause and fix |
| --- | --- |
| `npm install` fails with an engine error | Node is older than 22.17. Install a newer Node. |
| The app shows "Can't reach the database" | The Convex terminal is not running, or was started after the app. Start `npm run convex`, wait for "Convex functions ready!", then reload the page (restart `npm run dev` if `.env.local` did not exist when it started). |
| `npm run dev` says port 5173 is in use | Another copy is running. Stop it, or run `npx vite dev --port 5174` and use that port. |
| Convex prints different ports (for example 3212) | Port 3210 was taken, so it chose the next free pair and wrote them to `.env.local`. The app follows that file. The `scripts/*-e2e.mjs` checks assume 3210/3211 and 5173, so free those ports before running them. |
| `Local backend did not start ... within N seconds` | A large local database is slow to open. `npm run convex` already allows 240 s; wait, and make sure no second `convex dev` is running. |
| Convex pushes fail with a TypeScript error | Convex type-checks the `convex/` folder on every save. Fix the error it prints; nothing is deployed until it passes. |
| The browser scripts cannot find a browser | They use the installed Google Chrome (`channel: 'chrome'`). Install Chrome, or change the channel in the script. |

## Notes for an agent working in the repository

- Read `AGENTS.md` first: conventions (imports use `#lib/...` with the file extension, SvelteKit 3
  specifics), commands, and the rules for several agents sharing one checkout.
- The two servers are long-running. Start each once, in the background or in its own terminal,
  and do not restart them to "refresh" things: Vite reloads on save and Convex pushes `convex/`
  on save. A server started inside a short-lived agent session stops when that session ends.
- `docs/ARCHITECTURE.md` explains the code layout, `docs/STUDY.md` what is measured and why,
  `docs/CUES.md` how the countdown cues are written, `convex/README.md` the data API.
- `legacy/` is the first single-file version of the game, kept for reference. Nothing imports it.
- `media/countdowns/` holds a short video of each of the thirteen conditions. Re-record them with
  `node scripts/record-cues.mjs` (needs the dev server and ffmpeg).
