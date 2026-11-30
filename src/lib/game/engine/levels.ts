import type { Difficulty } from '../types';
import { mazeForLevel } from './mazes';

/**
 * Level table: everything that changes from level to level and between difficulties.
 *
 * The numbers follow the first, single-file version of Circle Chase (the game on GitHub), so this
 * build plays like it: the player and every ghost keep one speed on every level and difficulty
 * (ghosts at `GHOST_PACE` of the player's speed, scared ones at `SCARED_PACE`), ghosts leave the pen
 * by time, and only the arcade power length shrinks from level to level.
 * Speeds are in tiles per second.
 */
/** Player speed in tiles per second, on every level, with or without a power-up. */
export const PLAYER_SPEED = 5.7;
/** Ghost speed as a share of the player's: slow enough that the player can outrun any ghost. */
export const GHOST_PACE = 0.6;
/** Scared ghosts, as a share of the player's speed (not of the ghosts'). */
export const SCARED_PACE = 0.35;
/** Leaving the pen, as a share of the ghost speed. */
export const PEN_PACE = 0.55;
/** In a tunnel mouth (a wrapping row, two tiles from either edge), as a share of the ghost speed. */
export const TUNNEL_PACE = 0.6;
/** Eaten ghosts (eyes) heading home, as a share of the player's speed. */
export const EYES_PACE = 1.9;

/**
 * Bonus items (our own set, one list shared by the engine and the renderer). `kind` is the drawing
 * in `render/items.ts`; the order is the order they first appear in, with points rising.
 */
export interface BonusItem {
	kind: number;
	name: string;
	points: number;
}
export const BONUS_ITEMS: readonly BonusItem[] = [
	{ kind: 2, name: 'Acorn', points: 150 },
	{ kind: 1, name: 'Mushroom', points: 250 },
	{ kind: 5, name: 'Teacup', points: 400 },
	{ kind: 3, name: 'Lantern', points: 600 },
	{ kind: 4, name: 'Pinwheel', points: 900 },
	{ kind: 6, name: 'Kite', points: 1300 },
	{ kind: 0, name: 'Gem', points: 1800 },
	{ kind: 7, name: 'Rocket', points: 2500 }
];
/** The bonus item drawn as `kind` (falls back to the first). */
export const bonusItem = (kind: number): BonusItem => BONUS_ITEMS.find((b) => b.kind === kind) ?? BONUS_ITEMS[0];

export interface DifficultyDef {
	label: string;
	lives: number;
	/** Arcade power length on level 1 in seconds; half a second less each level, never under 2 s. */
	fright: number;
	/** Seconds after a life starts at which each ghost (hunter, ambusher, guard, drifter) leaves the pen. */
	release: [number, number, number, number];
	/** Alternating scatter / chase lengths in seconds, starting with scatter. Ends with Infinity. */
	waves: number[];
}
export const DIFFICULTY: Record<Difficulty, DifficultyDef> = {
	easy: { label: 'Easy', lives: 5, fright: 9, release: [0, 3, 7, 11], waves: [9, 15, 9, 15, 7, Infinity] },
	normal: { label: 'Normal', lives: 3, fright: 6, release: [0, 2, 5, 8], waves: [7, 20, 7, 20, 5, Infinity] },
	hard: { label: 'Hard', lives: 3, fright: 3.5, release: [0, 1, 3, 5], waves: [5, 25, 4, Infinity] }
};

export interface LevelInfo {
	level: number;
	difficulty: Difficulty;
	mazeId: string;
	mazeName: string;
	/** Ready to show: "Level 3 · Circuit". */
	label: string;
	/** Player speed, normally and while a power-up is on (the same: a power-up gives no speed boost). */
	playerSpeed: number;
	playerPowerSpeed: number;
	ghostSpeed: number;
	/** Scared ghosts. Constant for the whole power-up, so speed never hints at the time left. */
	ghostScaredSpeed: number;
	/** Ghosts (not the player) in a tunnel mouth. */
	ghostTunnelSpeed: number;
	/** On the way out of the pen. */
	ghostPenSpeed: number;
	/** Eaten ghosts heading home. */
	eyesSpeed: number;
	/** Arcade power length in seconds. Study mode ignores it and draws from `frightRange`. */
	powerTime: number;
	/** Alternating scatter / chase lengths in seconds, starting with scatter. Ends with Infinity. */
	waves: number[];
	bonus: BonusItem;
	/** Seconds after a life starts at which each ghost leaves the pen (hunter, ambusher, guard, drifter). */
	releaseAt: [number, number, number, number];
}

/** The arcade power never lasts less than this, on any level or difficulty. */
export const MIN_POWER_TIME = 2;

/** Everything the rules need for one level at one difficulty. Pure; cheap enough to call per frame. */
export function levelInfo(level: number, difficulty: Difficulty = 'normal'): LevelInfo {
	level = Math.max(1, Math.floor(level));
	const diff = DIFFICULTY[difficulty] ?? DIFFICULTY.normal;
	const maze = mazeForLevel(level);
	const ghost = PLAYER_SPEED * GHOST_PACE;
	return {
		level,
		difficulty,
		mazeId: maze.id,
		mazeName: maze.name,
		label: `Level ${level} · ${maze.name}`,
		playerSpeed: PLAYER_SPEED,
		playerPowerSpeed: PLAYER_SPEED,
		ghostSpeed: ghost,
		ghostScaredSpeed: PLAYER_SPEED * SCARED_PACE,
		ghostTunnelSpeed: ghost * TUNNEL_PACE,
		ghostPenSpeed: ghost * PEN_PACE,
		eyesSpeed: PLAYER_SPEED * EYES_PACE,
		powerTime: Math.max(MIN_POWER_TIME, diff.fright - (level - 1) * 0.5),
		waves: diff.waves.slice(),
		bonus: BONUS_ITEMS[Math.min(level, BONUS_ITEMS.length) - 1],
		releaseAt: [...diff.release]
	};
}
