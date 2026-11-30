import {
	DIRS, DOOR, PATH, PEN, WALL, GHOST_IDS,
	type Dir, type Facing, type Frame, type Game, type GameConfig, type GameEvent,
	type GhostId, type GhostMode, type Maze, type Popup, type PowerEndReason, type Scene
} from '../types';
import { flood, mazeForLevel } from './mazes';
import { pathDistances } from './paths';
import { DIFFICULTY, MIN_POWER_TIME, levelInfo, type LevelInfo } from './levels';

/**
 * Game rules. No page access here, so the same code runs in tests, bots and the browser.
 * The ghosts behave as in the first, single-file version of the game (speeds, targets, waves, pen
 * release by time, power-ups); the player's controls and the scoring are this version's own.
 */

export { DIFFICULTY, PLAYER_SPEED, type DifficultyDef } from './levels';
export const READY_TIME = 1.8, DEATH_TIME = 1.6, CLEAR_TIME = 2.2;
/**
 * Seconds an early key press or swipe is kept. The wanted direction is used at the first junction
 * where it is possible, or replaced by the next press; this only drops a wish nothing came of.
 */
export const TURN_MEMORY = 1.5;
/** How far before a tile centre (in tiles) the player may already start a turn. Ghosts never do. */
export const CORNER_WINDOW = 0.35;
const EAT_FREEZE = 0.35; // the board holds still for a moment when a ghost is eaten
/** The player loses a moment for each dot eaten (genre convention), a little more for a power dot. */
export const DOT_PAUSE = 0.015;
const POWER_PAUSE = 0.06;
const HIT_RADIUS2 = 0.36; // squared distance in tiles at which player and ghost touch
const BONUS_AT = [0.25, 0.6]; // share of the level's dots eaten at which the bonus item appears
const BONUS_STAY = [7.5, 9]; // seconds the bonus item stays, drawn between these
/** One extra life, once per game, at this many points. */
export const EXTRA_LIFE_AT = 10000;
const POWER_POINTS = 40, DOT_POINTS = 10;
/** Points for the first, second, third and fourth ghost caught in one power-up. */
export const CHAIN_POINTS = [150, 300, 500, 800] as const;
/**
 * Study rules (`powerLock`): power dots stay off the board until this long after a power-up ends,
 * so the aftermath of a trial is never cut short by a new power-up.
 */
export const POWER_LOCK_AFTER = 3;
const RESPAWN_CLEARANCE = 3; // a power dot does not grow back right under the player

/**
 * Scatter corner of each ghost: hunter top right, ambusher top left, guard bottom left, drifter
 * bottom right, one tile in from the outer wall (on a 19 by 21 maze: [17, 1], [1, 1], [1, 19],
 * [17, 19]). The targets are on the board, so a ghost circles the block next to its corner.
 */
export function scatterCorner(m: Pick<Maze, 'W' | 'H'>, id: GhostId): [number, number] {
	const right = id === 'hunter' || id === 'drifter', bottom = id === 'guard' || id === 'drifter';
	return [right ? m.W - 2 : 1, bottom ? m.H - 2 : 1];
}
/** The Guard chases only while the player is at or below this row, on a maze that sets none. */
export const GUARD_LINE = 10;
/** The Drifter aims at the player plus an offset of up to this many tiles per axis... */
const DRIFT = 5;
/** ...drawn again this often (seconds). */
const DRIFT_EVERY = 2;

export const DEFAULT_CONFIG: GameConfig = {
	mode: 'arcade', difficulty: 'normal', seed: 1, startLevel: 1,
	frightRange: null, powerRespawn: 0, infiniteLives: false, scaredFlee: null, scaredSpeedShare: null
};
/**
 * Study mode: the normal game (3 lives, the maze's own power dots only, the next level and maze
 * after a clear, ghosts as in arcade rules) with one change: every power-up lasts a random time
 * from `frightRange`, so players cannot learn the length by heart and must read the cue. Nothing
 * in the rules reads the time left.
 */
export const STUDY_CONFIG: GameConfig = {
	mode: 'study', difficulty: 'normal', seed: 1, startLevel: 1,
	frightRange: [4, 8], powerRespawn: 0, infiniteLives: false, fixedLevel: false, powerLock: false
};
/**
 * Earlier study levers, now off by default. Kept so the options can still be tried (and tested):
 * `scaredFlee: STUDY_FLEE` makes scared ghosts close to the player run from it, and
 * `scaredSpeedShare: STUDY_SCARED_SHARE` sets their speed to that share of the player's.
 */
export const STUDY_FLEE = { radius: 7, random: 0.25 } as const;
export const STUDY_SCARED_SHARE = 0.75;

/** Small seeded random number generator (mulberry32). */
export function makeRng(seed: number): () => number {
	let s = seed | 0;
	return () => {
		s = (s + 0x6d2b79f5) | 0;
		let t = Math.imul(s ^ (s >>> 15), 1 | s);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** The game as the engine builds it: the shared `Game` contract plus a few engine extras. */
export interface EngineGame extends Game {
	/** Snapshot without handing over the pending events (for bots and debug views). */
	peek(): Frame;
	/** Speeds, power length, maze and so on for the current level. */
	readonly info: LevelInfo;
	/** Jump straight to the READY screen of a level (debug views, previews, tests). Keeps the score. */
	goToLevel(level: number): void;
}

interface Mover { x: number; y: number; t: number; dir: Dir }
interface Player extends Mover {
	face: Facing;
	/** Leftover offset from a corner cut short, shrinking to zero as the player moves on. */
	ox: number;
	oy: number;
}
interface Ghost extends Mover {
	id: GhostId;
	index: number;
	mode: GhostMode;
	scared: boolean;
	/** Reverse at the next chance (mode change, power-up start). */
	flip: boolean;
	revertedAt: number;
	eatenAt: number;
	/** Drifter: its current offset from the player while chasing, and when to draw the next one. */
	drift: [number, number];
	driftAt: number;
}

/** A game event without its time stamp. */
type EventBody = GameEvent extends infer E ? (E extends unknown ? Omit<E, 't'> : never) : never;

const rev = (d: Dir): Dir => (d < 0 ? -1 : (((d + 2) % 4) as Dir));

export function createGame(partial: Partial<GameConfig> = {}): EngineGame {
	const config: GameConfig = { ...DEFAULT_CONFIG, ...partial };
	if (!(config.difficulty in DIFFICULTY)) config.difficulty = 'normal';
	const rng = makeRng(config.seed);

	let m: Maze, dots: Uint8Array, lv: LevelInfo;
	let dotsLeft = 0, smallLeft = 0, smallTotal = 0, smallEaten = 0;
	let distExit: Int16Array, distHome: Int16Array, tunnel: Uint8Array;
	let level = Math.max(1, config.startLevel | 0), score = 0, lives = DIFFICULTY[config.difficulty].lives;
	let deaths = 0, extraGiven = false;
	let phase: Frame['phase'] = 'ready', phaseTime = 0, time = 0;
	let player: Player, ghosts: Ghost[] = [];
	let want: Dir = -1, wantAge = 0, eatPause = 0;
	let powerOn = false, fright = 0, frightTotal = 0, chain = 0, powerSerial = 0;
	let powerStartedAt = -1, powerEndedAt = -1, powerEndReason: PowerEndReason | null = null;
	// lifeTime: seconds played since this life started (ghosts leave the pen by it).
	let hitStop = 0, modeIndex = 0, modeTime = 0, lifeTime = 0;
	let popups: Popup[] = [], events: GameEvent[] = [];
	let respawns: { i: number; at: number }[] = [];
	let bonus: { kind: number; points: number; left: number } | null = null, bonusShown = 0;

	/** The level table, with the `scaredSpeedShare` option applied (so `info` tells bots the real speeds). */
	function rulesFor(n: number): LevelInfo {
		const base = levelInfo(n, config.difficulty);
		const share = config.scaredSpeedShare;
		return share ? { ...base, ghostScaredSpeed: share * base.playerPowerSpeed } : base;
	}
	const emit = (e: EventBody) => events.push({ t: time, ...e } as GameEvent);
	const wrapX = (x: number) => ((x % m.W) + m.W) % m.W;
	const tileAt = (x: number, y: number) => (y < 0 || y >= m.H ? WALL : m.tiles[y * m.W + wrapX(x)]);
	const wave = (): 'scatter' | 'chase' => (modeIndex % 2 === 0 ? 'scatter' : 'chase');
	const setPhase = (p: Frame['phase']) => { phase = p; phaseTime = 0; };
	const pos = (e: Mover): [number, number] => {
		if (e.dir < 0) return [e.x, e.y];
		const d = DIRS[e.dir];
		return [e.x + d.x * e.t, e.y + d.y * e.t];
	};

	function loadLevel() {
		m = mazeForLevel(level);
		lv = rulesFor(level);
		dots = m.dotsInit.slice();
		dotsLeft = m.dotTotal;
		smallTotal = 0;
		for (let i = 0; i < dots.length; i++) if (dots[i] === 1) smallTotal++;
		smallLeft = smallTotal;
		smallEaten = 0;
		distExit = flood(m, m.exit);
		distHome = flood(m, m.home);
		tunnel = tunnelMouths(m);
		respawns = [];
		// Study rules: a maze cleared during a power-up comes back within the lock; its power dots
		// wait until the lock lifts like any other.
		if (config.powerLock && config.powerRespawn > 0 && powerEndedAt >= 0 && time < powerEndedAt + POWER_LOCK_AFTER) {
			for (let i = 0; i < dots.length; i++) {
				if (dots[i] !== 2) continue;
				dots[i] = 0;
				dotsLeft--;
				respawns.push({ i, at: time });
			}
		}
		bonus = null;
		bonusShown = 0;
		resetActors();
	}

	function resetActors() {
		player = { x: m.start[0], y: m.start[1], dir: 1, face: 1, t: 0, ox: 0, oy: 0 };
		ghosts = GHOST_IDS.map((id, i): Ghost => {
			const [x, y] = i === 0 ? m.exit : m.penSlots[(i - 1) % m.penSlots.length];
			return {
				id, index: i, x, y, t: 0, dir: i === 0 ? 1 : 0, mode: i === 0 ? 'active' : 'waiting',
				scared: false, flip: false,
				revertedAt: ghosts[i]?.revertedAt ?? -1, eatenAt: ghosts[i]?.eatenAt ?? -1,
				drift: [0, 0], driftAt: 0
			};
		});
		endPower('died');
		want = -1; wantAge = 0; eatPause = 0; chain = 0; hitStop = 0; modeIndex = 0; modeTime = 0; lifeTime = 0;
		bonus = null;
	}

	function addScore(n: number) {
		score += n;
		if (!extraGiven && score >= EXTRA_LIFE_AT) { extraGiven = true; lives++; emit({ type: 'extra' }); }
	}

	// ---- power-up ----
	function startPower() {
		// A second power dot while the power is on starts it again from full (the running power-up
		// ends as 'refreshed' and a new one begins).
		if (powerOn) endPower('refreshed');
		// Study mode: the length comes only from the range, so it is the same at every level.
		const range = config.frightRange;
		frightTotal = range ? range[0] + rng() * (range[1] - range[0]) : Math.max(MIN_POWER_TIME, lv.powerTime);
		fright = frightTotal;
		powerOn = true;
		chain = 0;
		powerSerial++;
		powerStartedAt = time;
		powerEndReason = null;
		// Every ghost turns scared, even those still in the pen (they come out scared); only eaten ones
		// (eyes on their way home) don't. Ghosts out in the maze turn around.
		for (const g of ghosts) {
			if (g.mode === 'returning') continue;
			g.scared = true;
			if (g.mode === 'active') g.flip = true;
		}
		// One power-up at a time: the other power dots step out until this one is over.
		if (config.powerLock && config.powerRespawn > 0) {
			for (let i = 0; i < dots.length; i++) {
				if (dots[i] !== 2) continue;
				dots[i] = 0;
				dotsLeft--;
				respawns.push({ i, at: time });
			}
		}
	}

	function endPower(reason: PowerEndReason) {
		if (!powerOn) return;
		powerOn = false;
		fright = 0;
		powerEndedAt = time;
		powerEndReason = reason;
		for (const g of ghosts) {
			if (g.scared && reason === 'expired') g.revertedAt = time;
			g.scared = false;
		}
		emit({ type: 'powerEnd', reason });
	}

	// ---- main loop ----
	function update(dt: number) {
		for (const p of popups) p.age += dt;
		if (popups.length) popups = popups.filter((p) => p.age < 1);
		// Eating a ghost freezes the whole board, game time included.
		if (phase === 'playing' && hitStop > 0) { hitStop -= dt; return; }
		time += dt;
		phaseTime += dt;
		if (phase === 'ready') { if (phaseTime >= READY_TIME) setPhase('playing'); return; }
		if (phase === 'dying') {
			if (phaseTime < DEATH_TIME) return;
			if (lives <= 0) { setPhase('over'); emit({ type: 'over' }); }
			else {
				resetActors();
				setPhase('ready');
			}
			return;
		}
		if (phase === 'clear') {
			if (phaseTime >= CLEAR_TIME) { if (!config.fixedLevel) level++; loadLevel(); setPhase('ready'); emit({ type: 'level', level }); }
			return;
		}
		if (phase !== 'playing') return;
		step(dt);
	}

	function step(dt: number) {
		if (want >= 0 && (wantAge += dt) > TURN_MEMORY) want = -1;
		if (powerOn) {
			fright -= dt;
			if (fright <= 0) endPower('expired');
		} else if (modeIndex < lv.waves.length - 1) {
			// The scatter/chase clock stands still during a power-up.
			modeTime += dt;
			if (modeTime >= lv.waves[modeIndex]) {
				modeIndex++;
				modeTime = 0;
				for (const g of ghosts) if (g.mode === 'active') g.flip = true;
				emit({ type: 'mode', mode: wave() });
			}
		}
		lifeTime += dt;
		releaseGhosts();
		tickPickups(dt);
		for (const g of ghosts) if (g.id === 'drifter' && g.mode === 'active' && time >= g.driftAt) pickDrift(g);

		movePlayer(dt);
		if (phase !== 'playing') return;
		checkHits();
		if (phase !== 'playing' || hitStop > 0) return;
		for (const g of ghosts) moveGhost(g, dt);
		checkHits();
	}

	/** Ghosts leave the pen at set times after the life started (`releaseAt`), whatever the player eats. */
	function releaseGhosts() {
		for (const g of ghosts) if (g.mode === 'waiting' && lifeTime >= lv.releaseAt[g.index]) g.mode = 'leaving';
	}

	function tickPickups(dt: number) {
		if (bonus && (bonus.left -= dt) <= 0) bonus = null;
		if (!respawns.length) return;
		// Study rules: no power dot comes back while a power-up runs or during its aftermath.
		if (config.powerLock && (powerOn || (powerEndedAt >= 0 && time < powerEndedAt + POWER_LOCK_AFTER))) return;
		const [px, py] = pos(player);
		respawns = respawns.filter((r) => {
			if (time < r.at) return true;
			const x = r.i % m.W, y = (r.i / m.W) | 0;
			if (Math.abs(px - x) + Math.abs(py - y) < RESPAWN_CLEARANCE) return true;
			dots[r.i] = 2;
			dotsLeft++;
			emit({ type: 'powerRespawn', x, y });
			return false;
		});
	}

	// ---- player ----
	const open = (x: number, y: number, d: Dir) => d >= 0 && tileAt(x + DIRS[d].x, y + DIRS[d].y) === PATH;

	function movePlayer(dt: number) {
		const p = player;
		// Reversing is allowed at any moment.
		if (want >= 0 && p.dir >= 0 && want === rev(p.dir)) {
			if (p.t > 0) { const d = DIRS[p.dir]; p.x = wrapX(p.x + d.x); p.y += d.y; p.t = 1 - p.t; }
			p.dir = want; p.face = want as Facing; want = -1;
		}
		const lost = Math.min(dt, eatPause);
		eatPause -= lost;
		let dist = (powerOn ? lv.playerPowerSpeed : lv.playerSpeed) * (dt - lost);
		for (let n = 0; dist > 1e-9 && n < 8; n++) {
			if (p.t === 0) {
				if (want >= 0 && open(p.x, p.y, want)) { p.dir = want; want = -1; }
				else if (p.dir < 0 || !open(p.x, p.y, p.dir)) { p.dir = -1; break; }
				p.face = p.dir as Facing;
			} else if (want >= 0 && want !== p.dir && 1 - p.t <= CORNER_WINDOW) {
				// Cut the corner: jump the bookkeeping to the next tile and keep the leftover as an
				// offset that shrinks while the player already moves along the new corridor.
				const d = DIRS[p.dir], nx = wrapX(p.x + d.x), ny = p.y + d.y;
				if (open(nx, ny, want)) {
					p.ox -= d.x * (1 - p.t);
					p.oy -= d.y * (1 - p.t);
					p.x = nx; p.y = ny; p.t = 0;
					p.dir = want; p.face = want as Facing; want = -1;
				}
			}
			const s = Math.min(dist, 1 - p.t);
			p.t += s; dist -= s;
			p.ox = shrink(p.ox, s);
			p.oy = shrink(p.oy, s);
			if (p.t >= 1 - 1e-9) { const d = DIRS[p.dir]; p.x = wrapX(p.x + d.x); p.y += d.y; p.t = 0; }
		}
		// A pickup is eaten once the player is more than halfway onto its tile.
		const [px, py] = playerPos();
		eatAt(wrapX(Math.round(px)), Math.round(py));
	}
	const shrink = (v: number, s: number) => (v > 0 ? Math.max(0, v - s) : Math.min(0, v + s));
	const playerPos = (): [number, number] => {
		const [x, y] = pos(player);
		return [x + player.ox, y + player.oy];
	};

	function eatAt(x: number, y: number) {
		if (y < 0 || y >= m.H) return;
		const i = y * m.W + x;
		if (bonus && x === m.bonusTile[0] && y === m.bonusTile[1]) {
			addScore(bonus.points);
			popups.push({ x, y, text: '+' + bonus.points, age: 0 });
			emit({ type: 'bonus', points: bonus.points, x, y, kind: bonus.kind });
			bonus = null;
		}
		const d = dots[i];
		if (!d) return;
		dots[i] = 0;
		dotsLeft--;
		if (d === 2) {
			addScore(POWER_POINTS);
			eatPause += POWER_PAUSE;
			startPower();
			emit({ type: 'power', x, y, total: frightTotal });
			if (config.powerRespawn > 0) respawns.push({ i, at: time + config.powerRespawn });
		} else {
			addScore(DOT_POINTS);
			eatPause += DOT_PAUSE;
			smallLeft--;
			smallEaten++;
			emit({ type: 'dot', x, y });
			if (bonusShown < BONUS_AT.length && smallEaten >= BONUS_AT[bonusShown] * smallTotal) {
				bonusShown++;
				bonus = { kind: lv.bonus.kind, points: lv.bonus.points, left: BONUS_STAY[0] + rng() * (BONUS_STAY[1] - BONUS_STAY[0]) };
				emit({ type: 'bonusShow', x: m.bonusTile[0], y: m.bonusTile[1], kind: bonus.kind });
			}
		}
		// The maze is clear when every small dot is gone. Power dots count too, unless they grow back.
		if (smallLeft === 0 && (config.powerRespawn > 0 || dotsLeft === 0)) {
			endPower('cleared');
			bonus = null;
			setPhase('clear');
			emit({ type: 'clear' });
		}
	}

	// ---- ghosts ----
	function ghostSpeed(g: Ghost) {
		if (g.mode === 'returning') return lv.eyesSpeed;
		// Leaving the pen, scared or not, at the pen speed.
		if (g.mode === 'leaving' || g.mode === 'waiting') return lv.ghostPenSpeed;
		// Scared: one speed everywhere, tunnels included.
		if (g.scared) return lv.ghostScaredSpeed;
		if (tunnel[g.y * m.W + wrapX(g.x)] === 1) return lv.ghostTunnelSpeed;
		return lv.ghostSpeed;
	}

	function ghostCan(g: Ghost, d: number) {
		const t = tileAt(g.x + DIRS[d].x, g.y + DIRS[d].y);
		if (t === WALL) return false;
		if (t === DOOR || t === PEN) return g.mode === 'leaving' || g.mode === 'returning';
		return true;
	}

	/** Where a ghost is heading. Pure: reads the board, changes nothing. */
	function targetFor(g: Ghost): [number, number] {
		if (g.mode === 'returning') return m.home;
		if (g.mode !== 'active') return m.exit;
		const p = player, f = DIRS[p.face];
		const corner = scatterCorner(m, g.id);
		if (wave() === 'scatter') return corner;
		switch (g.id) {
			case 'hunter':
				// Straight at the player.
				return [p.x, p.y];
			case 'ambusher':
				// Three tiles ahead of where the player is facing, to cut them off.
				return [p.x + f.x * 3, p.y + f.y * 3];
			case 'guard':
				// Chases only while the player is in the lower part of the maze; otherwise keeps to its corner.
				return p.y >= (m.guardLine ?? GUARD_LINE) ? [p.x, p.y] : corner;
			default:
				// Drifter: the player plus an offset that changes every couple of seconds.
				return [p.x + g.drift[0], p.y + g.drift[1]];
		}
	}

	function pickDrift(g: Ghost) {
		g.drift = [Math.round(rng() * 2 * DRIFT - DRIFT), Math.round(rng() * 2 * DRIFT - DRIFT)];
		g.driftAt = time + DRIFT_EVERY;
	}

	function chooseDir(g: Ghost): Dir {
		const choices: number[] = [];
		for (let d = 0; d < 4; d++) if (ghostCan(g, d)) choices.push(d);
		if (!choices.length) return -1;
		if (g.mode === 'leaving' || g.mode === 'returning') {
			const dist = g.mode === 'leaving' ? distExit : distHome;
			let best = choices[0], bestD = Infinity;
			for (const d of choices) {
				const n = dist[(g.y + DIRS[d].y) * m.W + wrapX(g.x + DIRS[d].x)];
				if (n >= 0 && n < bestD) { bestD = n; best = d; }
			}
			return best as Dir;
		}
		let pool = choices.filter((d) => d !== rev(g.dir));
		if (!pool.length) pool = choices;
		// Scared ghosts turn at random (or, with the `scaredFlee` option, run from a player close by).
		// Either way the same rule for the whole power-up: nothing here reads the time left.
		if (g.scared) {
			const flee = config.scaredFlee;
			// (Arcade rules draw no extra random number here, so their games stay as they were.)
			if (flee && rng() >= flee.random) {
				const far = playerField();
				const here = far[g.y * m.W + wrapX(g.x)];
				if (here >= 0 && here <= flee.radius) {
					let best: number[] = [], bestD = -Infinity;
					for (const d of pool) {
						const n = far[(g.y + DIRS[d].y) * m.W + wrapX(g.x + DIRS[d].x)];
						const v = n < 0 ? here : n; // a door or pen tile: no gain
						if (v > bestD) { bestD = v; best = [d]; }
						else if (v === bestD) best.push(d);
					}
					return best[best.length > 1 ? Math.floor(rng() * best.length) : 0] as Dir;
				}
			}
			return pool[Math.floor(rng() * pool.length)] as Dir;
		}
		const [tx, ty] = targetFor(g);
		let best = pool[0], bestD = Infinity;
		for (const d of pool) {
			const dd = (g.x + DIRS[d].x - tx) ** 2 + (g.y + DIRS[d].y - ty) ** 2;
			if (dd < bestD) { bestD = dd; best = d; }
		}
		return best as Dir;
	}

	/** Path distances from the player's tile, kept until the player stands on another tile. */
	let fieldKey = '', field: Int16Array = new Int16Array(0);
	function playerField(): Int16Array {
		const [px, py] = pos(player);
		const tx = wrapX(Math.round(px)), ty = Math.round(py);
		const key = `${m.id}:${tx},${ty}`;
		if (key !== fieldKey) { fieldKey = key; field = pathDistances(m, [tx, ty]); }
		return field;
	}

	function flip(g: Ghost) {
		if (g.dir < 0) return;
		if (g.t > 0) { const d = DIRS[g.dir]; g.x = wrapX(g.x + d.x); g.y += d.y; g.t = 1 - g.t; }
		g.dir = rev(g.dir);
	}

	function arrive(g: Ghost) {
		// Out of the pen: active, scared or not as it was, and still heading the way it came out.
		if (g.mode === 'leaving' && g.x === m.exit[0] && g.y === m.exit[1]) g.mode = 'active';
		else if (g.mode === 'returning' && g.x === m.home[0] && g.y === m.home[1]) g.mode = 'leaving';
	}

	function moveGhost(g: Ghost, dt: number) {
		if (g.mode === 'waiting') return;
		if (g.flip) { g.flip = false; if (g.mode === 'active') flip(g); }
		let dist = ghostSpeed(g) * dt;
		for (let n = 0; dist > 1e-9 && n < 8; n++) {
			if (g.t === 0) {
				arrive(g);
				g.dir = chooseDir(g);
				if (g.dir < 0) return;
			}
			const s = Math.min(dist, 1 - g.t);
			g.t += s; dist -= s;
			if (g.t >= 1 - 1e-9) { const d = DIRS[g.dir]; g.x = wrapX(g.x + d.x); g.y += d.y; g.t = 0; }
		}
	}

	function checkHits() {
		const [px, py] = playerPos();
		for (const g of ghosts) {
			// Ghosts on their way out of the pen can touch the player too (at the door); eyes cannot.
			if (g.mode === 'waiting' || g.mode === 'returning') continue;
			const [gx, gy] = pos(g);
			let dx = Math.abs(px - gx);
			dx = Math.min(dx, m.W - dx);
			const dy = py - gy;
			if (dx * dx + dy * dy > HIT_RADIUS2) continue;
			if (g.scared) {
				chain = Math.min(chain + 1, CHAIN_POINTS.length);
				const points = CHAIN_POINTS[chain - 1];
				addScore(points);
				g.scared = false;
				g.mode = 'returning';
				g.eatenAt = time;
				hitStop = EAT_FREEZE;
				popups.push({ x: gx, y: gy, text: '+' + points, age: 0 });
				emit({ type: 'eat', ghost: g.id, points, x: gx, y: gy, left: fright });
				continue;
			}
			deaths++;
			if (!config.infiniteLives) lives--;
			emit({ type: 'die', by: g.id });
			endPower('died');
			setPhase('dying');
			return;
		}
	}

	function snapshot(): Frame {
		const [px, py] = playerPos();
		return {
			t: time, phase, phaseTime, level, mazeId: m.id, score, lives, dotsLeft,
			player: { x: px, y: py, dir: player.dir, face: player.face, moving: player.dir >= 0 },
			ghosts: ghosts.map((g) => {
				let [x, y] = pos(g);
				// Waiting ghosts bob up and down in the pen (driven by game time, so replays match).
				if (g.mode === 'waiting') y += 0.2 * Math.sin(time * 5 + g.index * 2);
				return { id: g.id, x, y, dir: g.dir, mode: g.mode, scared: g.scared, revertedAt: g.revertedAt, eatenAt: g.eatenAt };
			}),
			power: {
				left: powerOn ? fright : 0, total: frightTotal, startedAt: powerStartedAt, endedAt: powerEndedAt,
				endReason: powerEndReason, chain, serial: powerSerial
			},
			bonus: bonus ? { kind: bonus.kind, x: m.bonusTile[0], y: m.bonusTile[1], left: bonus.left } : null,
			popups: popups.map((p) => ({ ...p })),
			events
		};
	}

	function frame(): Frame {
		const f = snapshot();
		events = [];
		return f;
	}

	loadLevel();
	events = [];

	return {
		config,
		get maze() { return m; },
		get dots() { return dots; },
		get deaths() { return deaths; },
		get info() { return lv; },
		steer(d: Facing) { want = d; wantAge = 0; },
		update,
		frame,
		peek() { return { ...snapshot(), events: events.slice() }; },
		scene(): Scene { return { maze: m, dots, frame: frame() }; },
		targetOf(id: GhostId) {
			const g = ghosts.find((e) => e.id === id)!;
			return targetFor(g);
		},
		goToLevel(n: number) {
			endPower('cleared');
			level = Math.max(1, Math.floor(n));
			loadLevel();
			setPhase('ready');
			emit({ type: 'level', level });
		}
	};
}

/**
 * Tunnel mouths, where ghosts slow down: on each row that wraps, the two tiles nearest each edge
 * (x <= 1 or x >= W - 2), as in the first version of the game.
 */
export function tunnelMouths(m: Maze): Uint8Array {
	const out = new Uint8Array(m.W * m.H);
	for (const y of m.tunnelRows) for (const x of [0, 1, m.W - 2, m.W - 1]) out[y * m.W + x] = 1;
	return out;
}

/**
 * Tunnel tiles: on each tunnel row, the open run from each edge that has walls above and below
 * (the tube). The maze checks use them; ghosts slow down only in `tunnelMouths`.
 */
export function tunnelTiles(m: Maze): Uint8Array {
	const out = new Uint8Array(m.W * m.H);
	const closed = (x: number, y: number) =>
		(y <= 0 || m.tiles[(y - 1) * m.W + x] !== PATH) && (y >= m.H - 1 || m.tiles[(y + 1) * m.W + x] !== PATH);
	for (const y of m.tunnelRows) {
		for (let x = 0; x < m.W && m.tiles[y * m.W + x] === PATH && closed(x, y); x++) out[y * m.W + x] = 1;
		for (let x = m.W - 1; x >= 0 && m.tiles[y * m.W + x] === PATH && closed(x, y); x--) out[y * m.W + x] = 1;
	}
	return out;
}
