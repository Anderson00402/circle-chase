import { afterEach, describe, expect, it, vi } from 'vitest';

// The controls tests ("feel") need a long straight corridor from the start, so they play on one of
// the retired mazes; every other test plays the game's own mazes. Unset `pick.id`: no change.
const pick = vi.hoisted(() => ({ id: '' }));
vi.mock('./mazes', async (orig) => {
	const real = await orig<typeof import('./mazes')>();
	return { ...real, mazeForLevel: (l: number, same?: string) => (pick.id ? real.mazeById(pick.id) : real.mazeForLevel(l, same)) };
});

import {
	CHAIN_POINTS, CLEAR_TIME, DEATH_TIME, DIFFICULTY, EXTRA_LIFE_AT, GUARD_LINE, PLAYER_SPEED, POWER_LOCK_AFTER, READY_TIME,
	STUDY_CONFIG, STUDY_FLEE, STUDY_SCARED_SHARE, TURN_MEMORY, createGame, scatterCorner, tunnelMouths, type EngineGame
} from './game';
import { pathDistances, tileOf } from './paths';
import { createBot, type BotOptions } from './bot';
import { GHOST_PACE, SCARED_PACE, levelInfo } from './levels';
import { RETIRED_MAZE_DEFS, allMazes } from './mazes';
import { DIRS, GHOST_IDS, PATH, type Dir, type Frame, type GameConfig, type GameEvent, type Maze } from '../types';

const STEP = 1 / 120;

/**
 * The tile a mover's bookkeeping stands on (the one it is leaving), from its drawn position and
 * direction. Only exact when the coordinate across the direction of travel is whole (no corner
 * offset under way); callers check `straight` first.
 */
function tileBehind(m: Maze, x: number, y: number, dir: Dir): [number, number] {
	const e = 1e-7;
	let tx = Math.round(x), ty = Math.round(y);
	if (dir === 3) tx = Math.floor(x + e);
	else if (dir === 1) tx = Math.ceil(x - e);
	else if (dir === 2) ty = Math.floor(y + e);
	else if (dir === 0) ty = Math.ceil(y - e);
	return [((tx % m.W) + m.W) % m.W, ty];
}
const whole = (v: number) => Math.abs(v - Math.round(v)) < 1e-7;
/** Moving along one axis with the other one on a tile centre. */
const straight = (x: number, y: number, dir: Dir) => dir < 0 ? whole(x) && whole(y) : dir % 2 === 0 ? whole(x) : whole(y);
/**
 * Seconds since the player last changed direction. Right after a corner cut the drawn position
 * carries an offset that the bookkeeping does not, for up to a third of a tile.
 */
function turnClock() {
	let dir: Dir = -1, at = -Infinity;
	return (f: Frame) => {
		const d = f.player.moving ? f.player.dir : -1;
		if (d !== dir) { dir = d; at = f.t; }
		return f.t - at;
	};
}
/** Distance moved between two positions, across the wrap. */
function moved(m: Maze, a: { x: number; y: number }, b: { x: number; y: number }) {
	let dx = Math.abs(a.x - b.x);
	dx = Math.min(dx, m.W - dx);
	return dx + Math.abs(a.y - b.y);
}

/** Runs a game for `seconds` of updates, collecting every event. Stops early when `until` says so. */
function run(game: EngineGame, seconds: number, pilot?: () => void, until?: (e: GameEvent[]) => boolean) {
	const events: GameEvent[] = [];
	for (let i = 0; i < seconds / STEP; i++) {
		pilot?.();
		game.update(STEP);
		const ev = game.frame().events;
		events.push(...ev);
		if (until && ev.length && until(ev)) break;
	}
	return events;
}

function botGame(config: Partial<GameConfig>, bot: Partial<BotOptions> = {}) {
	const game = createGame(config);
	const b = createBot(game, { seed: config.seed ?? 1, ...bot });
	return { game, bot: b, pilot: () => b.step() };
}

describe('game flow', () => {
	it('is deterministic for a seed', () => {
		const a = botGame({ seed: 7 }, { skill: 0.8 }), b = botGame({ seed: 7 }, { skill: 0.8 });
		run(a.game, 40, a.pilot);
		run(b.game, 40, b.pilot);
		expect(JSON.stringify(a.game.frame())).toBe(JSON.stringify(b.game.frame()));
		const c = botGame({ seed: 8 }, { skill: 0.8 });
		run(c.game, 40, c.pilot);
		expect(JSON.stringify(c.game.frame())).not.toBe(JSON.stringify(a.game.frame()));
	});

	it('goes READY -> playing -> clear -> next level', () => {
		const { game, pilot } = botGame({ seed: 2, infiniteLives: true });
		expect(game.frame().phase).toBe('ready');
		run(game, READY_TIME - 0.1);
		expect(game.frame().phase).toBe('ready');
		run(game, 0.2);
		expect(game.frame().phase).toBe('playing');
		const firstMaze = game.maze.id;
		const events = run(game, 400, pilot, (ev) => ev.some((e) => e.type === 'clear'));
		expect(events.some((e) => e.type === 'clear'), 'bot cleared level 1').toBe(true);
		expect(game.frame().phase).toBe('clear');
		expect(game.frame().power.left).toBe(0);
		const later = run(game, CLEAR_TIME + 0.1);
		expect(later.find((e) => e.type === 'level')).toMatchObject({ level: 2 });
		const f = game.frame();
		expect(f.phase).toBe('ready');
		expect(f.level).toBe(2);
		expect(game.maze.id).not.toBe(firstMaze);
		expect(f.mazeId).toBe(game.maze.id);
		expect(f.dotsLeft).toBe(game.maze.dotTotal);
		expect(game.info.label).toBe(levelInfo(2).label);
		run(game, READY_TIME + 0.1);
		expect(game.frame().phase).toBe('playing');
	});

	it('a player who never steers dies three times and the game is over', () => {
		const game = createGame({ seed: 4 });
		const events = run(game, 600, undefined, (ev) => ev.some((e) => e.type === 'over'));
		expect(events.filter((e) => e.type === 'die')).toHaveLength(3);
		expect(events.at(-1)?.type).toBe('over');
		const f = game.frame();
		expect(f.phase).toBe('over');
		expect(f.lives).toBe(0);
		expect(game.deaths).toBe(3);
		// Nothing moves once it is over.
		run(game, 2);
		expect(game.frame().player).toEqual(f.player);
	});

	it('after a death the board resets but the dots stay eaten', () => {
		const game = createGame({ seed: 4 });
		run(game, 600, undefined, (ev) => ev.some((e) => e.type === 'die'));
		const dotsLeft = game.frame().dotsLeft;
		expect(game.frame().phase).toBe('dying');
		run(game, DEATH_TIME + 0.05);
		const f = game.frame();
		expect(f.phase).toBe('ready');
		expect(f.lives).toBe(2);
		expect(f.dotsLeft).toBe(dotsLeft);
		expect([f.player.x, f.player.y]).toEqual(game.maze.start);
		expect(f.ghosts[0].mode).toBe('active');
		expect(f.ghosts.slice(1).every((g) => g.mode === 'waiting')).toBe(true);
	});

	it.each(['easy', 'normal', 'hard'] as const)('ghosts leave the pen at set times after each life starts, whatever is eaten (%s)', (difficulty) => {
		const release = DIFFICULTY[difficulty].release;
		if (difficulty === 'normal') expect(release).toEqual([0, 2, 5, 8]);
		expect(levelInfo(3, difficulty).releaseAt).toEqual(release);
		// One game that never steers (it eats little), one a bot plays (it eats a lot): same times.
		for (const pilotOn of [false, true]) {
			const { game, pilot } = botGame({ seed: 1, difficulty, infiniteLives: true });
			let lives = 0, start = -1;
			const leftAt: Record<string, number> = {};
			for (let i = 0; i < 120 / STEP && lives < 2; i++) {
				if (pilotOn) pilot();
				const before = game.peek();
				game.update(STEP);
				const f = game.frame();
				if (f.phase === 'playing' && before.phase === 'ready') { start = f.t; for (const k in leftAt) delete leftAt[k]; }
				if (f.phase !== 'playing' || start < 0) continue;
				for (const g of f.ghosts) {
					const b = before.ghosts.find((e) => e.id === g.id)!;
					if (b.mode === 'waiting' && g.mode !== 'waiting' && !(g.id in leftAt)) leftAt[g.id] = f.t - start;
				}
				if (Object.keys(leftAt).length === 3) {
					// Within one step of the set time (the first update of a life only starts it).
					for (let k = 1; k < 4; k++) expect(leftAt[GHOST_IDS[k]], `${difficulty} ${GHOST_IDS[k]}`).toBeCloseTo(release[k] + STEP, 1);
					lives++;
					for (const k in leftAt) delete leftAt[k];
					start = -1;
				}
			}
			expect(lives, `${difficulty} pilot ${pilotOn}`).toBeGreaterThanOrEqual(1);
		}
	});
});

describe('power-ups', () => {
	it('keeps full bookkeeping: start, end, reason, reverted and eaten ghosts, serial', () => {
		const { game, pilot } = botGame({ seed: 3, infiniteLives: true });
		let start: GameEvent | undefined, end: GameEvent | undefined;
		const eats: GameEvent[] = [];
		let reverted: string[] = [];
		for (let i = 0; i < 300 / STEP && !(start && end?.type === 'powerEnd' && end.reason === 'expired'); i++) {
			pilot();
			game.update(STEP);
			const f = game.frame();
			for (const e of f.events) {
				if (e.type === 'power') { start = e; end = undefined; eats.length = 0; }
				if (e.type === 'eat') eats.push(e);
				if (e.type === 'powerEnd' && start) {
					end = e;
					if (e.reason === 'expired') reverted = f.ghosts.filter((g) => g.revertedAt === e.t).map((g) => g.id);
				}
			}
			if (start && !end) {
				expect(f.power.startedAt).toBe(start.t);
				expect(f.power.left).toBeGreaterThan(0);
				expect(f.power.total).toBe(levelInfo(f.level).powerTime);
			}
		}
		expect(start && end, 'saw a power-up run out').toBeTruthy();
		const f = game.frame();
		expect(f.power.left).toBe(0);
		expect(f.power.endedAt).toBe(end!.t);
		expect(f.power.endReason).toBe('expired');
		expect(f.power.serial).toBeGreaterThanOrEqual(1);
		expect(end!.t - start!.t).toBeGreaterThanOrEqual(levelInfo(f.level).powerTime - 1e-6);
		for (const e of eats) if (e.type === 'eat') {
			expect(f.ghosts.find((g) => g.id === e.ghost)!.eatenAt).toBe(e.t);
			expect(e.left).toBeGreaterThan(0);
		}
		// Every ghost still scared at the end turned back at that moment; eaten ones did not.
		for (const id of reverted) expect(eats.some((e) => e.type === 'eat' && e.ghost === id && e.t > start!.t)).toBe(false);
		expect(reverted.length + eats.length).toBeGreaterThan(0);
	});

	it('game time stands still while the board freezes after eating a ghost', () => {
		const { game, pilot } = botGame({ seed: 3, infiniteLives: true });
		const events = run(game, 300, pilot, (ev) => ev.some((e) => e.type === 'eat'));
		const eat = events.find((e) => e.type === 'eat')!;
		expect(eat).toBeTruthy();
		const t0 = game.frame().t;
		run(game, 0.2);
		expect(game.frame().t).toBe(t0);
		run(game, 0.3);
		expect(game.frame().t).toBeGreaterThan(t0);
	});

	it.each([
		['arcade', { seed: 5, infiniteLives: true }],
		['study', { ...STUDY_CONFIG, seed: 5 }]
	] as const)('nothing in the rules hints at the time left (%s): scared ghosts keep one speed and one way of moving', (_, config) => {
		const { game, pilot } = botGame(config, { skill: 0.7 });
		const m = () => game.maze;
		let checked = 0, prev = game.frame();
		for (let i = 0; i < 400 / STEP && checked < 3000; i++) {
			pilot();
			game.update(STEP);
			const f = game.frame();
			if (f.phase === 'playing' && prev.phase === 'playing' && f.t > prev.t && f.level === prev.level && f.power.left > 0 && f.power.serial === prev.power.serial && !f.events.some((e) => e.type === 'eat' || e.type === 'die')) {
				const speed = game.info.ghostScaredSpeed;
				for (const g of f.ghosts) {
					const p = prev.ghosts.find((e) => e.id === g.id)!;
					// Scared ghosts keep one speed everywhere, tunnel mouths included.
					if (!g.scared || !p.scared || g.mode !== 'active' || p.mode !== 'active') continue;
					let dx = Math.abs(g.x - p.x);
					dx = Math.min(dx, m().W - dx);
					const moved = dx + Math.abs(g.y - p.y);
					if (moved > 0.5) continue; // the reversal at the start of the power-up
					expect(moved).toBeCloseTo(speed * (f.t - prev.t), 5);
					checked++;
				}
			}
			prev = f;
		}
		expect(checked).toBeGreaterThan(500);
	});

	it('study rules: scared ghosts move the same whatever the power length, up to the end', () => {
		// Two games alike in everything but the power length. The pilot keeps away from scared ghosts
		// and so never reads the time left; until the shorter power runs out, every ghost must be in
		// the same place in both: neither their turns nor their speed read the clock.
		for (const seed of [2, 6, 13]) {
			const a = botGame({ ...STUDY_CONFIG, seed, frightRange: [4, 4] }, { caution: 99 });
			const b = botGame({ ...STUDY_CONFIG, seed, frightRange: [8, 8] }, { caution: 99 });
			let compared = 0;
			for (let i = 0; i < 200 / STEP; i++) {
				a.pilot(); b.pilot();
				a.game.update(STEP); b.game.update(STEP);
				const fa = a.game.frame(), fb = b.game.frame();
				if (fa.power.serial > 1 || fa.events.some((e) => e.type === 'powerEnd' && e.reason === 'expired')) break;
				expect(fb.ghosts).toEqual(fa.ghosts);
				expect(fb.player).toEqual(fa.player);
				if (fa.power.left > 0) compared++;
			}
			expect(compared, `seed ${seed}`).toBeGreaterThan(3.5 * 120);
		}
	});

	it('scared ghosts turn at random under study and arcade rules; the scaredFlee option makes them run', () => {
		// Ghosts never turn back, so the rule acts at junctions. Follow each scared ghost tile by tile;
		// when it leaves a junction within the flee radius, check whether the exit it took leads
		// farthest from the player (of the exits it had, not counting the way it came).
		const share = (config: Partial<GameConfig>) => {
			let far = 0, all = 0;
			for (let seed = 1; seed <= 16; seed++) {
				// Power dots that grow back and no game over, for plenty of junctions to judge.
				const { game, pilot } = botGame({ ...config, seed, infiniteLives: true, powerRespawn: 12 }, { chase: 'eager' });
				const trail = new Map<string, number[]>();
				let field: Int16Array = new Int16Array(0);
				for (let i = 0; i < 150 / STEP; i++) {
					pilot();
					game.update(STEP);
					const f = game.frame();
					const m = game.maze;
					if (f.phase !== 'playing') { trail.clear(); field = new Int16Array(0); continue; }
					for (const g of f.ghosts) {
						if (!g.scared || g.mode !== 'active') { trail.delete(g.id); continue; }
						const [x, y] = tileOf(m, g.x, g.y), here = y * m.W + x;
						const tr = trail.get(g.id) ?? [];
						if (tr.at(-1) === here) continue;
						// A new tile: judge the junction the ghost just left, from where the player was then.
						if (tr.length >= 2 && field.length) {
							const [came, at] = tr.slice(-2), ax = at % m.W, ay = (at / m.W) | 0;
							const exits = DIRS.map((d) => ((ay + d.y) * m.W + ((ax + d.x + m.W) % m.W))).filter((j) => j !== came && m.tiles[j] === PATH);
							const d = exits.map((j) => field[j]);
							if (exits.length >= 2 && field[at] >= 0 && field[at] <= STUDY_FLEE.radius && d.every((v) => v >= 0) && new Set(d).size > 1) {
								all++;
								if (field[here] === Math.max(...d)) far++;
							}
						}
						trail.set(g.id, [...tr.slice(-1), here]);
					}
					field = pathDistances(m, [f.player.x, f.player.y]);
				}
			}
			return { share: far / all, all };
		};
		const study = share(STUDY_CONFIG), arcade = share({}), flee = share({ ...STUDY_CONFIG, scaredFlee: { ...STUDY_FLEE } });
		console.log('junctions where a scared ghost took the exit farthest from the player', { study, arcade, flee });
		for (const r of [study, arcade, flee]) expect(r.all).toBeGreaterThan(100);
		expect(study.share).toBeLessThan(0.6);
		expect(arcade.share).toBeLessThan(0.6);
		// With the option: 3 in 4 junctions flee, the rest are random (and may still pick the farthest exit).
		expect(flee.share).toBeGreaterThan(0.75);
	}, 90_000);

	it('ghost speeds follow the first version, the same under study and arcade rules', () => {
		for (const config of [STUDY_CONFIG, { seed: 1 }]) {
			const info = createGame(config).info;
			expect(info.playerSpeed).toBe(PLAYER_SPEED);
			expect(PLAYER_SPEED).toBe(5.7);
			// No power-up speed boost.
			expect(info.playerPowerSpeed).toBe(PLAYER_SPEED);
			expect(info.ghostSpeed).toBeCloseTo(0.6 * PLAYER_SPEED, 9);
			expect(info.ghostScaredSpeed).toBeCloseTo(0.35 * PLAYER_SPEED, 9);
			expect(info.ghostTunnelSpeed).toBeCloseTo(0.6 * info.ghostSpeed, 9);
			expect(info.ghostPenSpeed).toBeCloseTo(0.55 * info.ghostSpeed, 9);
			expect(info.eyesSpeed).toBeCloseTo(1.9 * PLAYER_SPEED, 9);
		}
		expect([GHOST_PACE, SCARED_PACE]).toEqual([0.6, 0.35]);
		// The option still sets the scared speed as a share of the player's power-up speed.
		const opt = createGame({ ...STUDY_CONFIG, scaredSpeedShare: STUDY_SCARED_SHARE }).info;
		expect(opt.ghostScaredSpeed).toBeCloseTo(STUDY_SCARED_SHARE * opt.playerPowerSpeed, 9);
	});

	it('ghosts and the player move at those speeds on the board', () => {
		// Per step, from frame to frame: normal ghosts, ghosts in a tunnel mouth, ghosts leaving the pen,
		// eyes, and the player with and without a power-up. Skips steps with a turn, a reversal, a wrap
		// or a freeze, and player steps near a dot (eating costs a moment).
		const seen = { ghost: 0, mouth: 0, pen: 0, eyes: 0, player: 0, playerPower: 0 };
		for (const seed of [1, 2, 3, 4]) {
			const { game, pilot } = botGame({ ...STUDY_CONFIG, seed, infiniteLives: true }, { chase: 'eager' });
			let prev = game.frame(), lastEat = -Infinity;
			const sinceTurn = turnClock();
			for (let i = 0; i < 120 / STEP; i++) {
				pilot();
				game.update(STEP);
				const f = game.frame(), m = game.maze, info = game.info, dt = f.t - prev.t;
				if (f.events.some((e) => e.type === 'dot' || e.type === 'power')) lastEat = f.t;
				const settled = sinceTurn(f) > 0.2;
				const steady = f.phase === 'playing' && prev.phase === 'playing' && dt > 0 && f.level === prev.level && !f.events.some((e) => e.type === 'eat' || e.type === 'die' || e.type === 'mode' || e.type === 'power');
				if (steady) {
					const mouths = tunnelMouths(m);
					for (const g of f.ghosts) {
						const p = prev.ghosts.find((e) => e.id === g.id)!;
						if (g.mode !== p.mode || g.dir !== p.dir || g.dir < 0 || g.scared !== p.scared || !straight(p.x, p.y, p.dir) || !straight(g.x, g.y, g.dir)) continue;
						const d = moved(m, p, g);
						if (d > 0.5) continue;
						const [tx, ty] = tileBehind(m, p.x, p.y, p.dir);
						if (g.mode === 'returning') { expect(d).toBeCloseTo(info.eyesSpeed * dt, 5); seen.eyes++; }
						else if (g.mode === 'leaving') { expect(d).toBeCloseTo(info.ghostPenSpeed * dt, 5); seen.pen++; }
						else if (g.mode === 'active' && !g.scared) {
							const mouth = mouths[ty * m.W + tx] === 1;
							expect(d, `${g.id} ${mouth ? 'mouth' : 'open'}`).toBeCloseTo((mouth ? info.ghostTunnelSpeed : info.ghostSpeed) * dt, 5);
							if (mouth) seen.mouth++; else seen.ghost++;
						}
					}
					const a = prev.player, b = f.player;
					if (settled && a.moving && b.moving && a.dir === b.dir && straight(a.x, a.y, a.dir) && straight(b.x, b.y, b.dir) && f.t - lastEat > 0.1) {
						const d = moved(m, a, b);
						if (d < 0.5) {
							expect(d).toBeCloseTo(PLAYER_SPEED * dt, 5);
							if (prev.power.left > 0) seen.playerPower++; else seen.player++;
						}
					}
				}
				prev = f;
			}
		}
		console.log('speed checks', seen);
		for (const [k, n] of Object.entries(seen)) expect(n, k).toBeGreaterThan(20);
	}, 60_000);

	it('a power dot scares every ghost but eyes, pen ghosts included; ghosts in the maze turn round; eaten ones come back normal', () => {
		let checkedPen = 0, checkedOut = 0, checkedBack = 0, flips = 0;
		for (const seed of [1, 2, 3, 4, 5, 6]) {
			const { game, pilot } = botGame({ seed, infiniteLives: true }, { chase: 'eager' });
			let prev = game.frame();
			const wasPenned = new Set<string>(), eaten = new Set<string>();
			for (let i = 0; i < 150 / STEP; i++) {
				pilot();
				game.update(STEP);
				const f = game.frame();
				const power = f.events.find((e) => e.type === 'power');
				if (power && prev.phase === 'playing') {
					wasPenned.clear(); eaten.clear();
					for (const g of f.ghosts) {
						const p = prev.ghosts.find((e) => e.id === g.id)!;
						expect(g.scared, `${g.id} ${g.mode}`).toBe(g.mode !== 'returning');
						if (g.mode === 'waiting' || g.mode === 'leaving') { wasPenned.add(g.id); checkedPen++; }
						// Out in the maze: it reversed (and may have turned again at a tile centre, never back the old way).
						if (g.mode === 'active' && p.mode === 'active' && p.dir >= 0 && !f.events.some((e) => e.type === 'eat')) { expect(g.dir).not.toBe(p.dir); flips++; }
					}
				}
				for (const e of f.events) if (e.type === 'eat') { eaten.add(e.ghost); wasPenned.delete(e.ghost); }
				if (f.power.left > 0) {
					for (const g of f.ghosts) {
						const p = prev.ghosts.find((e) => e.id === g.id)!;
						if (g.mode !== 'active' || p.mode === 'active') continue;
						// Just came out of the pen while the power is on.
						if (wasPenned.has(g.id)) { expect(g.scared, `${g.id} came out scared`).toBe(true); checkedOut++; }
						if (eaten.has(g.id)) { expect(g.scared, `${g.id} came back normal`).toBe(false); checkedBack++; }
					}
				}
				if (f.phase !== 'playing') { wasPenned.clear(); eaten.clear(); }
				prev = f;
			}
		}
		expect(checkedPen).toBeGreaterThan(3);
		expect(checkedOut).toBeGreaterThan(0);
		expect(checkedBack).toBeGreaterThan(0);
		expect(flips).toBeGreaterThan(10);
	});

	it('a second power dot during a power-up starts it again: the running one ends as refreshed', () => {
		// Arcade lengths (long on easy) leave time to reach a second power dot; the tracker closes the
		// first trial as 'refreshed' when it sees the serial go up.
		let refreshed = 0;
		for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
			const { game, pilot } = botGame({ ...STUDY_CONFIG, seed, frightRange: [9, 9], infiniteLives: true });
			for (let i = 0; i < 200 / STEP; i++) {
				pilot();
				const before = game.peek();
				game.update(STEP);
				const f = game.frame();
				const end = f.events.find((e) => e.type === 'powerEnd');
				if (end?.type !== 'powerEnd' || end.reason !== 'refreshed') continue;
				refreshed++;
				expect(before.power.left).toBeGreaterThan(0);
				const power = f.events.find((e) => e.type === 'power');
				expect(power, 'the new power-up starts on the same step').toBeTruthy();
				expect(f.power.serial).toBe(before.power.serial + 1);
				expect(f.power.startedAt).toBe(f.t);
				expect(f.power.endReason).toBe(null);
				expect(f.power.chain).toBe(0);
				expect(f.power.left).toBeGreaterThan(9 - 2 * STEP);
				for (const g of f.ghosts) expect(g.scared).toBe(g.mode !== 'returning');
			}
		}
		expect(refreshed).toBeGreaterThan(0);
	});
});

describe('ghost behaviour', () => {
	it('scatter corners sit one tile in from each corner of the maze', () => {
		const m = { W: 19, H: 21 };
		expect(GHOST_IDS.map((id) => scatterCorner(m, id))).toEqual([[17, 1], [1, 1], [1, 19], [17, 19]]);
		expect(scatterCorner({ W: 19, H: 19 }, 'guard')).toEqual([1, 17]);
		expect(scatterCorner({ W: 28, H: 31 }, 'drifter')).toEqual([26, 29]);
	});

	it('targets: corners in scatter; in chase the player, 3 tiles ahead of it, the player below the guard line, the player plus a drifting offset', () => {
		const counts = { scatter: 0, hunter: 0, ambusher: 0, guardChase: 0, guardCorner: 0, drifter: 0 };
		const offsets = new Set<string>();
		for (const seed of [1, 2, 3, 4]) {
			const { game, pilot } = botGame({ seed, infiniteLives: true }, { skill: 0.8 });
			let wave: 'scatter' | 'chase' = 'scatter';
			const sinceTurn = turnClock();
			for (let i = 0; i < 150 / STEP; i++) {
				pilot();
				game.update(STEP);
				const f = game.frame(), m = game.maze;
				for (const e of f.events) if (e.type === 'mode') wave = e.mode;
				if (f.phase !== 'playing') { wave = 'scatter'; continue; }
				const pl = f.player;
				if (sinceTurn(f) < 0.2 || !straight(pl.x, pl.y, pl.moving ? pl.dir : -1)) continue;
				const [px, py] = tileBehind(m, pl.x, pl.y, pl.moving ? pl.dir : -1);
				for (const g of f.ghosts) {
					if (g.mode !== 'active') continue;
					const t = game.targetOf(g.id), corner = scatterCorner(m, g.id);
					if (wave === 'scatter') { expect(t, g.id).toEqual(corner); counts.scatter++; continue; }
					const face = DIRS[pl.face];
					if (g.id === 'hunter') { expect(t).toEqual([px, py]); counts.hunter++; }
					else if (g.id === 'ambusher') { expect(t).toEqual([px + face.x * 3, py + face.y * 3]); counts.ambusher++; }
					else if (g.id === 'guard') {
						if (py >= (m.guardLine ?? GUARD_LINE)) { expect(t).toEqual([px, py]); counts.guardChase++; }
						else { expect(t).toEqual(corner); counts.guardCorner++; }
					} else {
						const [ox, oy] = [t[0] - px, t[1] - py];
						expect(Math.abs(ox)).toBeLessThanOrEqual(5);
						expect(Math.abs(oy)).toBeLessThanOrEqual(5);
						offsets.add(`${seed}:${ox},${oy}`);
						counts.drifter++;
					}
				}
			}
		}
		for (const [k, n] of Object.entries(counts)) expect(n, k).toBeGreaterThan(50);
		expect(offsets.size).toBeGreaterThan(8);
	}, 30_000);

	it('the drifter draws a new offset every 2 seconds while it is out', () => {
		let gaps = 0;
		for (const seed of [3, 4]) {
			const { game, pilot } = botGame({ seed, infiniteLives: true });
			const sinceTurn = turnClock();
			// Changes seen since the drifter last came out (its clock only runs while it is out), each as
			// the span it happened in: after the old offset was last seen, by the time the new one was.
			let changes: [number, number][] = [], last = '', lastSeen = 0;
			for (let i = 0; i < 120 / STEP; i++) {
				pilot();
				game.update(STEP);
				const f = game.frame(), m = game.maze;
				const d = f.ghosts.find((g) => g.id === 'drifter')!;
				const turned = sinceTurn(f) < 0.2;
				if (f.phase !== 'playing' || d.mode !== 'active') { changes = []; last = ''; continue; }
				const pl = f.player;
				if (turned || !straight(pl.x, pl.y, pl.moving ? pl.dir : -1)) continue;
				const [px, py] = tileBehind(m, pl.x, pl.y, pl.moving ? pl.dir : -1);
				// In scatter the target is the corner and shows no offset; the clock keeps running.
				const t = game.targetOf('drifter'), c = scatterCorner(m, 'drifter');
				if (t[0] === c[0] && t[1] === c[1]) continue;
				const key = `${t[0] - px},${t[1] - py}`;
				if (last && key !== last) {
					// Two changes are a whole number of 2 s beats apart (the same offset twice shows as 4 s).
					const now: [number, number] = [lastSeen, f.t];
					for (const [lo, hi] of changes) {
						const min = now[0] - hi, max = now[1] - lo;
						const beat = Math.round(max / 2) * 2;
						expect(beat >= min - 1e-6 && beat <= max + 1e-6 && beat > 0, `seed ${seed}: gap between ${min.toFixed(2)} and ${max.toFixed(2)}`).toBe(true);
						if (max - min < 0.5) gaps++;
					}
					changes = [now];
				}
				last = key;
				lastSeen = f.t;
			}
		}
		expect(gaps).toBeGreaterThan(5);
	});

	it.each(['easy', 'normal', 'hard'] as const)('scatter and chase follow the wave table, the clock stops during a power-up and ghosts turn round at each change (%s)', (difficulty) => {
		const waves = DIFFICULTY[difficulty].waves;
		if (difficulty === 'normal') expect(waves).toEqual([7, 20, 7, 20, 5, Infinity]);
		expect(levelInfo(4, difficulty).waves).toEqual(waves);
		let changes = 0, turned = 0, sawPower = false;
		for (const seed of [1, 2]) {
			const { game, pilot } = botGame({ seed, difficulty, infiniteLives: true }, { skill: 0.9 });
			let k = 0, clock = 0;
			for (let i = 0; i < 200 / STEP; i++) {
				pilot();
				const before = game.peek();
				game.update(STEP);
				const f = game.frame();
				if (f.phase === 'ready') { k = 0; clock = 0; continue; }
				// The clock runs on steps that begin with the power off.
				if (before.phase === 'playing' && f.phase === 'playing') {
					if (before.power.left <= 0) clock += f.t - before.t;
					else sawPower = true;
				}
				const mode = f.events.find((e) => e.type === 'mode');
				if (mode?.type === 'mode') {
					expect(clock, `${difficulty} wave ${k}`).toBeCloseTo(waves[k], 1);
					expect(Math.abs(clock - waves[k])).toBeLessThan(1.5 * STEP);
					expect(mode.mode).toBe(k % 2 === 0 ? 'chase' : 'scatter');
					k++;
					clock = 0;
					changes++;
					for (const g of f.ghosts) {
						const p = before.ghosts.find((e) => e.id === g.id)!;
						if (g.mode === 'active' && p.mode === 'active' && p.dir >= 0 && !f.events.some((e) => e.type === 'eat' || e.type === 'die')) { expect(g.dir).not.toBe(p.dir); turned++; }
					}
				} else if (f.phase === 'playing' && k < waves.length - 1) expect(clock).toBeLessThan(waves[k] + STEP);
			}
		}
		expect(changes).toBeGreaterThan(2);
		expect(turned).toBeGreaterThan(2);
		expect(sawPower).toBe(true);
	}, 30_000);

	it('arcade power length is 6 s on level 1 and half a second less each level, never under 2 s', () => {
		for (const [level, want] of [[1, 6], [2, 5.5], [5, 4], [9, 2], [12, 2]] as const) {
			const game = createGame({ seed: 1, startLevel: level });
			expect(game.info.powerTime, `level ${level}`).toBe(want);
		}
		expect(createGame({ seed: 1, difficulty: 'easy' }).info.powerTime).toBe(9);
		expect(createGame({ seed: 1, difficulty: 'hard' }).info.powerTime).toBe(3.5);
	});
});

describe('scoring', () => {
	it('ghosts caught in one power-up score our own chain, and one extra life comes at 10,000 points', () => {
		const { game, pilot } = botGame({ seed: 3, infiniteLives: true }, { skill: 1 });
		const chains = new Map<number, number[]>();
		let extras = 0, serial = 0;
		for (let i = 0; i < 400 / STEP; i++) {
			pilot();
			game.update(STEP);
			const f = game.frame();
			for (const e of f.events) {
				if (e.type === 'power') serial++;
				if (e.type === 'eat') chains.set(serial, [...(chains.get(serial) ?? []), e.points]);
				if (e.type === 'extra') extras++;
			}
		}
		expect(chains.size).toBeGreaterThan(0);
		for (const pts of chains.values()) expect(pts).toEqual(CHAIN_POINTS.slice(0, pts.length));
		const score = game.frame().score;
		expect(EXTRA_LIFE_AT).toBe(10000);
		expect(score).toBeGreaterThan(EXTRA_LIFE_AT);
		// Once per game, as in the first version.
		expect(extras).toBe(1);
	});

	it('the bonus event names the item that was eaten', () => {
		const { game, pilot } = botGame({ seed: 2, infiniteLives: true });
		let shown = -1;
		for (let i = 0; i < 300 / STEP; i++) {
			pilot();
			game.update(STEP);
			for (const e of game.frame().events) {
				if (e.type === 'bonusShow') shown = e.kind;
				if (e.type === 'bonus') { expect(e.kind).toBe(shown); expect(e.points).toBe(game.info.bonus.points); return; }
			}
		}
		throw new Error('the bot never ate a bonus item');
	});
});

describe('study mode', () => {
	it('keeps power lengths in range at every level, and power dots never grow back', () => {
		const { game, pilot } = botGame({ ...STUDY_CONFIG, seed: 5, infiniteLives: true }, { skill: 0.9 });
		const powers: GameEvent[] = [];
		let level = 1, perLevel = 0;
		for (let i = 0; i < 300 / STEP; i++) {
			pilot();
			game.update(STEP);
			const f = game.frame();
			for (const e of f.events) {
				expect(e.type).not.toBe('powerRespawn');
				if (e.type === 'power') { powers.push(e); perLevel++; }
			}
			if (f.level !== level) { level = f.level; perLevel = 0; }
			// Only the maze's own power dots, each eaten at most once.
			let onBoard = 0, start = 0;
			for (let j = 0; j < game.dots.length; j++) { if (game.dots[j] === 2) onBoard++; if (game.maze.dotsInit[j] === 2) start++; }
			expect(onBoard + perLevel).toBe(start);
		}
		expect(level, 'cleared at least one maze').toBeGreaterThan(1);
		expect(powers.length).toBeGreaterThan(4);
		for (const e of powers) if (e.type === 'power') {
			expect(e.total).toBeGreaterThanOrEqual(4);
			expect(e.total).toBeLessThanOrEqual(8);
		}
		expect(new Set(powers.map((e) => (e.type === 'power' ? e.total : 0))).size).toBeGreaterThan(1);
		// Deep into the game the range still decides, not the level table.
		game.goToLevel(9);
		const late = run(game, 120, pilot).filter((e) => e.type === 'power');
		expect(late.length).toBeGreaterThan(0);
		for (const e of late) if (e.type === 'power') expect(e.total).toBeGreaterThanOrEqual(4);
	});

	it('has 3 lives: the third death ends the game', () => {
		expect(STUDY_CONFIG.infiniteLives).toBe(false);
		const game = createGame({ ...STUDY_CONFIG, seed: 9 });
		expect(game.frame().lives).toBe(3);
		const events = run(game, 600, undefined, (ev) => ev.some((e) => e.type === 'over'));
		expect(events.filter((e) => e.type === 'die')).toHaveLength(3);
		expect(events.at(-1)?.type).toBe('over');
		expect(game.deaths).toBe(3);
		expect(game.frame().phase).toBe('over');
		expect(game.frame().lives).toBe(0);
		// The option still forgives deaths.
		const forgiving = createGame({ ...STUDY_CONFIG, seed: 9, infiniteLives: true });
		run(forgiving, 200);
		expect(forgiving.deaths).toBeGreaterThanOrEqual(3);
		expect(forgiving.frame().phase).not.toBe('over');
	});

	it('uses the plain game rules apart from the power length', () => {
		expect(STUDY_CONFIG).toMatchObject({ mode: 'study', difficulty: 'normal', frightRange: [4, 8], powerRespawn: 0, infiniteLives: false, fixedLevel: false, powerLock: false });
		expect(STUDY_CONFIG.scaredFlee ?? null).toBe(null);
		expect(STUDY_CONFIG.scaredSpeedShare ?? null).toBe(null);
	});
});

describe('feel', () => {
	// The first retired maze has long corridors from the start; the controls are the same on every maze.
	const longCorridors = () => { pick.id = RETIRED_MAZE_DEFS[0].id; };
	afterEach(() => { pick.id = ''; });

	it('the player can start a buffered turn just before the tile centre', () => {
		longCorridors();
		const game = createGame({ seed: 1 });
		const m = game.maze;
		run(game, READY_TIME + 0.02);
		// Run left from the start until just short of a tile with an opening above it.
		let f = game.frame(), turnX = -1;
		for (let i = 0; i < 400 && turnX < 0; i++) {
			game.update(STEP);
			f = game.frame();
			const next = Math.floor(f.player.x);
			const frac = f.player.x - next;
			if (frac > 0.05 && frac < 0.3 && m.tiles[(f.player.y - 1) * m.W + next] === 0) turnX = next;
		}
		expect(turnX).toBeGreaterThan(0);
		const y0 = f.player.y;
		game.steer(0);
		game.update(STEP);
		f = game.frame();
		expect(f.player.dir).toBe(0);
		expect(f.player.x).toBeGreaterThan(turnX); // still easing onto the new lane
		expect(f.player.y).toBeLessThan(y0); // but already moving up
		run(game, 0.2);
		expect(game.frame().player.x).toBe(turnX);
	});

	/** Level 1 runs the player left from the start along a corridor; the first opening above is `upX`. */
	function runLeft() {
		longCorridors();
		const game = createGame({ seed: 1, infiniteLives: true });
		const m = game.maze, [sx, sy] = m.start;
		let upX = -1;
		for (let x = sx - 1; x > 0 && upX < 0; x--) if (m.tiles[(sy - 1) * m.W + x] === 0) upX = x;
		run(game, READY_TIME + 0.02);
		return { game, m, sy, upX };
	}
	/** Runs until the player has left row `y` or `seconds` pass. */
	function untilOffRow(game: EngineGame, y: number, seconds: number) {
		for (let i = 0; i < seconds / STEP; i++) {
			game.update(STEP);
			if (Math.abs(game.frame().player.y - y) > 0.5) break;
		}
		return game.frame().player;
	}

	it('a key pressed 3.3 tiles before a junction still turns there', () => {
		const { game, sy, upX } = runLeft();
		expect(upX).toBeGreaterThan(0);
		while (game.frame().player.x > upX + 3.3) game.update(STEP);
		expect(game.frame().player.x).toBeGreaterThan(upX + 3.2);
		game.steer(0);
		const p = untilOffRow(game, sy, 3);
		expect(p.dir).toBe(0);
		expect(Math.round(p.x)).toBe(upX);
	});

	it('a later press replaces the wanted turn', () => {
		const { game, sy, upX } = runLeft();
		game.steer(2); // down: there is no opening below until the far end
		game.update(STEP);
		game.steer(0);
		const p = untilOffRow(game, sy, 3);
		expect(p.dir).toBe(0);
		expect(Math.round(p.x)).toBe(upX);
	});

	it('a wish nothing comes of is dropped after about a second and a half', () => {
		const { game, m, sy } = runLeft();
		expect(TURN_MEMORY).toBeCloseTo(1.5);
		// Down is open only at the far left end of the row; the player gets there after the memory is gone.
		let downX = -1;
		for (let x = m.start[0] - 1; x > 0; x--) if (m.tiles[(sy + 1) * m.W + x] === 0) { downX = x; break; }
		const tiles = m.start[0] - downX;
		expect(tiles / game.info.playerSpeed).toBeGreaterThan(TURN_MEMORY + 0.1);
		game.steer(2);
		run(game, tiles / game.info.playerSpeed + 1);
		const p = game.frame().player;
		expect(p.y).toBe(sy);
		expect(Math.round(p.x)).toBe(downX);
		expect(p.moving).toBe(false);
	});

	it('a swipe held for one moment turns as well as a held key', () => {
		// The page steers once per swipe; the engine must keep it, the same as one key press.
		const a = runLeft(), b = runLeft();
		for (const g of [a.game, b.game]) while (g.frame().player.x > a.upX + 2.5) g.update(STEP);
		a.game.steer(0);
		for (let i = 0; i < 60; i++) { if (i % 4 === 0) b.game.steer(0); b.game.update(STEP); }
		const pa = untilOffRow(a.game, a.sy, 3), pb = untilOffRow(b.game, b.sy, 3);
		expect(Math.round(pa.x)).toBe(a.upX);
		expect(Math.round(pb.x)).toBe(a.upX);
	});

	it('update is cheap: a simulated minute runs in well under a second', () => {
		// Real play: a bot keeps the board busy (ghosts out, power-ups, eats). Only update and frame are timed.
		const { game, pilot } = botGame({ seed: 11, infiniteLives: true }, { skill: 0.9 });
		let spent = 0, steps = 0;
		for (let i = 0; i < 60 / STEP; i++) {
			pilot();
			const t0 = performance.now();
			game.update(STEP);
			if (i % 2 === 0) game.frame();
			spent += performance.now() - t0;
			steps++;
		}
		expect(game.frame().t).toBeGreaterThan(55);
		expect(spent).toBeLessThan(150);
		expect(steps).toBe(7200);
	});

});

describe('levels', () => {
	it('study rules move on to the next level and maze after a clear; the fixedLevel option keeps the maze', () => {
		expect(STUDY_CONFIG.fixedLevel).toBe(false);
		for (const fixedLevel of [false, true]) {
			const { game, pilot } = botGame({ ...STUDY_CONFIG, seed: 2, infiniteLives: true, fixedLevel });
			const first = game.maze.id;
			const events = run(game, 400, pilot, (ev) => ev.some((e) => e.type === 'level'));
			const lv = events.find((e) => e.type === 'level');
			expect(lv, `fixedLevel ${fixedLevel}`).toBeTruthy();
			if (fixedLevel) { expect(game.frame().level).toBe(1); expect(game.maze.id).toBe(first); }
			else {
				expect(game.frame().level).toBe(2);
				if (allMazes().length > 1) expect(game.maze.id).not.toBe(first);
				expect(game.maze.id).toBe(allMazes()[1 % allMazes().length].id);
			}
		}
	});
});

describe('power lock (option, off in study rules)', () => {
	const LOCK: Partial<GameConfig> = { ...STUDY_CONFIG, powerRespawn: 12, powerLock: true, infiniteLives: true, fixedLevel: true };

	it('never refreshes a power-up with a second power dot', () => {
		for (const seed of [1, 2, 3]) {
			const game = createGame({ ...LOCK, seed });
			const bot = createBot(game, { seed });
			let powers = 0;
			for (let i = 0; i < 120 * 150; i++) {
				bot.step();
				game.update(1 / 120);
				const f = game.frame();
				for (const e of f.events) {
					if (e.type === 'power') powers++;
					if (e.type === 'powerEnd') expect(e.reason).not.toBe('refreshed');
				}
				if (f.power.left > 0) expect(Array.from(game.dots).includes(2)).toBe(false);
			}
			expect(powers).toBeGreaterThan(3);
		}
	});

	it('power dots stay off the board until 3 s after a power-up ended', () => {
		let respawns = 0;
		for (const seed of [1, 2, 3, 4]) {
			const game = createGame({ ...LOCK, seed });
			const bot = createBot(game, { seed });
			let endedAt = -Infinity;
			for (let i = 0; i < 150 / STEP; i++) {
				bot.step();
				game.update(STEP);
				const f = game.frame();
				for (const e of f.events) {
					if (e.type === 'powerEnd') endedAt = e.t;
					if (e.type === 'power') expect(e.t - endedAt).toBeGreaterThanOrEqual(POWER_LOCK_AFTER - 1e-9);
					if (e.type === 'powerRespawn') { respawns++; expect(e.t - endedAt).toBeGreaterThanOrEqual(POWER_LOCK_AFTER - 1e-9); }
				}
				if (f.power.left <= 0 && f.t - endedAt < POWER_LOCK_AFTER) expect(Array.from(game.dots).includes(2)).toBe(false);
			}
		}
		expect(respawns).toBeGreaterThan(4);
	});
});
