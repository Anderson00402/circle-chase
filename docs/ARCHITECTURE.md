# Architecture

> Pages this file mentions as "the dashboard" or "replays" are on branch `10-version`, not here. What is
> measured and stored is the same.


```
engine  ──Frame──▶  renderer + cue  ──▶ canvas          (what the player sees)
   │
   └────Scene────▶  telemetry ──▶ Convex ──▶ dashboard, replays   (what we learn)
```

Everything talks through the plain-data contracts in `src/lib/game/types.ts`. Read that file first.

## The one rule that makes replays work

A **Frame** is a snapshot of the board. A **Scene** is a Frame plus the maze and the current dots.
The renderer and every cue are **pure functions of a Scene**: the same scene always draws the same
picture. So:

- a replay is a list of recorded scenes drawn again with the same renderer and cue, and it shows
  exactly what the player saw, including the countdown cue;
- scrubbing backwards, pausing and slow motion come for free;
- a recorded moment can be re-drawn with a *different* cue to compare.

To keep this true, drawing code must not keep state that depends on earlier frames. Particles,
embers, sparkles and so on are computed from game time (for example hashed from an index and
`now`), not simulated step by step. Caches keyed by maze, tile size or colour are fine.

## Folders and who owns them

| Path | What it is |
| --- | --- |
| `src/lib/game/types.ts` | Contracts. Shared; additive changes only. |
| `src/lib/game/engine/` | Rules: mazes, levels, ghost behaviour, power-ups, bot. No DOM. Deterministic for a seed. |
| `src/lib/game/render/` | Canvas renderer: maze, characters, effects, HUD pieces drawn on the board. |
| `src/lib/game/audio/` | Synthesized sound. |
| `src/lib/game/cues/` | One file per countdown cue plus the registry `index.ts`. |
| `src/lib/game/Game.svelte` | The playable board: loop, input, sizing, overlay. Emits scenes through `onframe`. |
| `src/lib/telemetry/` | Turns scenes into trials, metrics and replay clips; sends them to Convex. |
| `convex/` | Schema, mutations and queries. |
| `src/lib/ui/` | Shared UI components and design tokens. |
| `src/lib/charts/` | Chart components for the dashboard. |
| `src/routes/` | Pages: home, play, study, cues gallery, dashboard, replays. |
| `docs/` | This file, `STUDY.md` (what is measured and why), `CUES.md` (how to write a cue). |
| `legacy/` | The first single-file version, its 10 cue experiments, and the old tracker. Reference only. |

## Engine

`createGame(config)` returns a `Game`: `steer(dir)`, `update(dt)` (call with a fixed 1/120 s step),
`frame()` / `scene()`. All randomness comes from `config.seed`.

- `createGame` actually returns an `EngineGame` (`engine/game.ts`), a superset of `Game` with
  `peek()` (a snapshot that leaves the events in place), `info` (the current level's settings) and
  `goToLevel(n)`.
- `engine/levels.ts` holds the level table (`levelInfo(level, difficulty)`: maze, speeds, power
  length, waves, bonus item); `engine/mazes.ts` the five mazes and `engine/validate.ts` their rules;
  `engine/bot.ts` an autopilot used for previews, tests and simulated data; `engine/paths.ts` path
  distances through the maze.
- `STUDY_CONFIG` (`mode: 'study'`) is the normal game with one change since 2026-11-18: every
  power-up lasts a random time from `frightRange` (4 to 8 s). Otherwise it plays like arcade rules:
  3 lives and game over, the maze's own power dots only (`powerRespawn` 0), no lock between
  power-ups, the three mazes in turn with each level's speeds, ghosts as in the original game. The
  older study levers stay in the engine, off: `powerRespawn`, `infiniteLives`, `fixedLevel`,
  `powerLock`, `scaredFlee`, `scaredSpeedShare` (docs/STUDY.md "Study-rule levers"). Previews
  (`src/lib/study/preview-scenes.ts`) still turn some on for their scripted power-up.
- Game over (`phase: 'over'`, event `over`) ends a run: `Game.svelte`'s `onover` tells `RunBoard`,
  and the play page closes the block and shows the summary.
- `src/lib/sim/` plays simulated participants through the same engine and tracker; `yield.ts`
  says where power-ups go, `recover.test.ts` checks planted versus recovered without Convex.
- `Frame.power` describes the power-up: `left`, `total`, `startedAt`, `endedAt`, `endReason`,
  `serial`. Each ghost carries `scared`, `revertedAt` (when the timer turned it dangerous again)
  and `eatenAt`.
- `Frame.events` lists what happened since the previous `frame()` call.

## Renderer and cues

`createRenderer(canvas).draw(scene, { cue, reduceMotion })` draws in this order, giving the cue a
hook at each step:

1. maze walls → `cue.walls`
2. pickups → `cue.dots` (may replace)
3. `cue.under`
4. ghosts → `cue.ghost` (may replace or decorate each one)
5. player → `cue.player`
6. `cue.over`
7. score popups and banners

Each hook receives a `CueContext` with the canvas, tile size, the scene, a ready-made `power`
summary (`left`, `frac`, `sinceExpired`...), the palette and default drawing helpers. A cue may
also implement `sound(prev, frame, sfx)`.

The old implementations of the ten ideas live on the branches listed in `legacy/hub/index.html`
(worktrees under `~/.t3/worktrees/MazeGame/`); they are a starting point, not a spec.

## Data flow

`Game.svelte` calls `onframe(scene, game)` for every live frame. The telemetry module consumes
those, keeps a rolling buffer of recent scenes, measures each power-up as one **trial**, cuts a
**clip** around the end of the power-up, and writes both to Convex. It also keeps the **whole run**
(`telemetry/runrec.ts`): 10 Hz scenes, inputs, events and notes in chunks of about 5 s of game
time, each written once (`runChunks`), plus one index document when the run closes
(`runRecordings`); there is no page to play it back on this branch. Pages subscribe with
`useQuery`, so the dashboard updates while someone is playing in another tab.
