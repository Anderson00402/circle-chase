# Circle Chase

Circle Chase is a maze-chase game built to answer one question: **do players know when a power-up
is about to run out, and which on-screen signal tells them best?** A researcher sits with each
participant, picks one of 13 signals ("cases") and lets them play it; every power-up is measured
automatically and stored in a local database, ready to download.

It is an internal tool for the people running the study, not a public site.

First time here? `SETUP.md` has the full, tested steps from a fresh clone. A new install starts with
a small set of simulated demo data (see below), so there is something to look at right away.

## Start it

The easiest way: double-click `Setup (macOS).command`, `Setup (Windows).bat` or
`Setup (Linux).sh` in this folder. From a fresh clone it installs what is missing (Node, if needed,
goes into `.tools/`), starts the database and the app, and opens the browser. Close the window to
stop. `SETUP.md` says exactly what it does.

The first start loads the simulated demo data (`data/simulated-demo.zip`, 1.5 MB): 6 bot
participants who played all 13 cases, about 1,000 power-ups. It shows on the Simulate page
(`/dev/simulate`), on the dashboard and replays under "Simulated", and in the downloads with
`?source=bot`; the run console and the human views stay empty until real people play. It is loaded only into a brand-new database, never over
existing data. To load it by hand: `npm run data:import` while `npm run convex` runs (this
replaces everything in the database).

By hand:

You need a recent Node (20 or later; developed on 26) and Google Chrome (for the checks).

```sh
npm install
npm run convex      # the database; leave it running in its own terminal
npm run dev         # the app; in a second terminal
```

Then open <http://localhost:5173>.

- `npm run convex` starts a local Convex backend on this machine (no account, nothing leaves the
  machine): the API on port 3210, downloads on port 3211. The first run creates `.env.local` with
  `PUBLIC_CONVEX_URL=http://127.0.0.1:3210` and `PUBLIC_CONVEX_SITE_URL=http://127.0.0.1:3211`.
- With a large database (a few GB) the backend needs about 30 s to start; the command already
  allows it 240 s. A fresh database, or one with only the demo data, starts in a second or two.
- The top bar says "Saved" when everything played has reached the database. If it says it cannot
  reach the database, check that `npm run convex` is still running; nothing played is lost, it is
  kept in the browser and sent when the database is back.

## The screen

| Screen | Address | What it is for |
| --- | --- | --- |
| **Run console** | `/` | Type the participant label, see the suggested next case, play it, rate it afterwards. |
| **Dashboard** | `/dashboard` | The results: which case leads, how sure that is, why, and the data quality. Live while people play. Human data by default; "Simulated" shows one simulator run at a time (a new install has the demo run). Downloads are in its header. |
| **Replays** | `/replays` | Every power-up with a clip, filterable by case, outcome and participant. Opens a player that shows exactly what the participant saw, with the moment of each decision marked. |

The dashboard and replays need the local database, so the website version (GitHub Pages, built with
`npm run build:web`) hides them and shows a short note if someone opens their address.

Two small developer pages sit apart in the top bar: the simulator (`/dev/simulate`) and a film
strip of the cues (`/dev/strip`).

## A session with a participant

1. Open the console (`/`). Type a label for the person (for example `P07`), or leave it empty and
   the console names them by their number (`#7`).
2. The console suggests the next case from a counterbalanced order (a balanced Latin square row
   picked by the participant's number). Keep the suggestion unless there is a reason not to; the
   order actually played is recorded either way.
3. Pick the run length (default 16 power-ups, about 7 minutes) and press Play. The participant
   plays with 3 lives; the run ends by itself after the last power-up has been measured, or at game
   over (the summary then says "Game over after 9 of 16 power-ups"). End run stops it early.
4. After the run, ask the two questions on screen (how clear the signal was, how much it got in the
   way, 1 to 7), or skip them.
5. Back on the console, the next suggested case is ready. All 13 cases take about 90 minutes of
   play; split them over two sittings rather than shortening the runs.

A refresh or a closed tab during a run is safe: the run continues where it was and its counts add
up across pages. The power-up that was on at the moment of the refresh is stored as interrupted and
left out of the rates.

If the database turns a write down several times (for example after a code change), a red "1 write
refused" button appears next to the save status. Open it to see what it is, try it again, download
it as a file, or discard it.

## Where the data is, and how to get it out

- Everything is in the local database under `.convex/local/default/` on this machine. Back it up
  by copying the `.convex` folder while `npm run convex` is stopped.
- **Downloads**: Power-ups (`trials`, one row per power-up with every measure; the JSON adds the
  10 Hz series), Answers (`ratings`, the questionnaire) and Runs (`blocks`, one row per run of a
  case). With `npm run convex` running, open
  `http://127.0.0.1:3211/export/trials.csv?source=human` and so on (`trials`, `ratings`, `blocks`;
  `.csv` or `.json`).
- In the files, `consoleNumber` is the participant number the console shows (`#7`);
  `participantNumber` is a different, overall count. Join on `participantId` or `consoleNumber`.
- A file that could not be read to the end says so on its last line (`EXPORT FAILED: ...`); a
  complete file never has that line.
- Every outcome can be worked out again from the Power-ups CSV alone: `node scripts/csv-reclassify.mjs`.

## Before a real study: clear the simulated data

A new install comes with the simulated demo data, and the simulator adds more. It is never mixed
into the human downloads, but a clean database is simpler:

1. Download anything you want to keep (`?source=bot`).
2. Open `/dev/simulate`, press "Delete all simulated data", type `delete simulated data` and confirm. Human rows are not
   touched. (Deleting runs in the background; the counts on that page fall to zero when it is done.)

To start completely fresh instead, stop `npm run convex`, move the `.convex` folder somewhere safe,
and start it again.

## The simulator, and what it is evidence of

`node scripts/simulate.mjs --preset planted --participants 40` plays the real game with simulated
players, through the same pipeline and database as people (`--preset flat` gives every case the
same quality; `--summary` prints the results of stored runs without playing). The data is tagged
as simulated and stays out of the human view.

It shows that the pipeline works: the planted run's order is recovered (rank correlation -0.99) and
the flat run shows no difference. **It is no evidence
about the signals themselves**: a simulated player cannot see a cue; it is told how well it knows
the time left. Its yield (about 5 decisions per run of 16 power-ups) is a guess about people, to be
checked in the pilot.

## Checks

| Command | What it checks | Time |
| --- | --- | --- |
| `npm test` | Unit tests: the game, the measure, the statistics, the outbox, the data functions (in-memory database) | under a minute |
| `npm run check` | Types across the whole project | about a minute |
| `npm run e2e` | In Chrome against the running app: a full run with refreshes, the outbox offline and after a closed tab, and every download (adds a little simulated play, deletes nothing) | several minutes |

The e2e checks need `npm run convex` and `npm run dev` running.

## The website

https://anderson00402.github.io/circle-chase/ is this app without its database: the same console,
cases and game, and **nothing played there is saved or sent**. A push to `main` rebuilds it
(`npm run build:web` in `.github/workflows/pages.yml`). To try that build here:

```sh
npm run build:web && mkdir -p /tmp/site && rm -rf /tmp/site/circle-chase && cp -R build /tmp/site/circle-chase
python3 -m http.server 5190 -d /tmp/site    # then open http://localhost:5190/circle-chase/
```

The earlier single-file game (`index.html`) and its version branches are at
[`/classic/`](https://anderson00402.github.io/circle-chase/classic/). The site build needs
`index.html` here. More: [`docs/WEBSITE.md`](docs/WEBSITE.md).

### Make your own version

The steps are in [`docs/WEBSITE.md`](docs/WEBSITE.md#make-your-own-version).

## Deeper documents

- [`docs/STUDY.md`](docs/STUDY.md): what is measured and why, every rule, the primary analysis
  fixed in advance, the checklist before collecting data, and the limitations to report.
- [`convex/README.md`](convex/README.md): the database, every function, the download columns, the
  outbox, database growth.
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md): how the code is organised (read before changing it).
- [`docs/CUES.md`](docs/CUES.md): the 13 signals.
- [`AGENTS.md`](AGENTS.md): conventions for anyone (or any agent) changing the code.

## Known limits

- **Local database only.** Data lives on the machine that runs `npm run convex`. Collecting on
  other machines, or on several at once, needs a Convex account and a cloud deployment (`npx convex
  deploy`), and the app's `PUBLIC_CONVEX_URL` pointed at it.
- **Sound has never been checked by ear.** Check it on the study machine before the first session.
- **No human data yet.** Every figure so far comes from the simulator. Run the 2 or 3 person pilot
  in `docs/STUDY.md` ("Before collecting data") first.
- **Study rules changed on 2026-11-18.** Study runs are now the normal game (3 lives, power dots
  that do not grow back, three mazes in turn, ghosts as in the original game) with a random 4 to 8 s
  power length. Data recorded before then used other rules and is not comparable (`docs/STUDY.md`).
- **Three mazes and one set of study rules.** Results may not carry over to other layouts or speeds.
- The database file grows with every power-up (about 50 KB each now; it was about 130 KB before
  the digests were split into chunks), so a large database takes longer to start.
