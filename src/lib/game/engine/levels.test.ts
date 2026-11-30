import { describe, expect, it } from 'vitest';
import { BONUS_ITEMS, DIFFICULTY, EYES_PACE, GHOST_PACE, MIN_POWER_TIME, PEN_PACE, PLAYER_SPEED, SCARED_PACE, TUNNEL_PACE, bonusItem, levelInfo } from './levels';
import { CHAIN_POINTS, EXTRA_LIFE_AT } from './game';
import { allMazes } from './mazes';
import type { Difficulty } from '../types';

const DIFFS: Difficulty[] = ['easy', 'normal', 'hard'];

describe('levelInfo', () => {
	it('names the level and its maze, and the mazes take turns', () => {
		const i = levelInfo(2), n = allMazes().length;
		expect(i.label).toBe(`Level 2 · ${i.mazeName}`);
		expect(levelInfo(2 + n).mazeId).toBe(levelInfo(2).mazeId);
		for (let l = 1; l <= n; l++) expect(levelInfo(l).mazeId).toBe(allMazes()[l - 1].id);
	});

	it('one speed for everyone on every level and difficulty, as in the first version', () => {
		expect([PLAYER_SPEED, GHOST_PACE, SCARED_PACE, PEN_PACE, TUNNEL_PACE, EYES_PACE]).toEqual([5.7, 0.6, 0.35, 0.55, 0.6, 1.9]);
		for (const d of DIFFS) for (let l = 1; l <= 30; l++) {
			const i = levelInfo(l, d);
			expect(i.playerSpeed).toBe(5.7);
			expect(i.playerPowerSpeed).toBe(i.playerSpeed);
			expect(i.ghostSpeed).toBeCloseTo(0.6 * 5.7, 9);
			expect(i.ghostScaredSpeed).toBeCloseTo(0.35 * 5.7, 9);
			expect(i.ghostTunnelSpeed).toBeCloseTo(0.6 * i.ghostSpeed, 9);
			expect(i.ghostPenSpeed).toBeCloseTo(0.55 * i.ghostSpeed, 9);
			expect(i.eyesSpeed).toBeCloseTo(1.9 * 5.7, 9);
			// The player can outrun any ghost; eyes outrun the player.
			expect(i.playerSpeed).toBeGreaterThan(i.ghostSpeed);
			expect(i.ghostScaredSpeed).toBeLessThan(i.ghostSpeed);
			expect(i.eyesSpeed).toBeGreaterThan(i.playerSpeed);
			expect(i.waves.at(-1)).toBe(Infinity);
		}
	});

	it('scatter and chase waves per difficulty, the same on every level', () => {
		expect(levelInfo(1, 'easy').waves).toEqual([9, 15, 9, 15, 7, Infinity]);
		expect(levelInfo(1).waves).toEqual([7, 20, 7, 20, 5, Infinity]);
		expect(levelInfo(1, 'hard').waves).toEqual([5, 25, 4, Infinity]);
		for (const d of DIFFS) for (let l = 2; l <= 20; l++) expect(levelInfo(l, d).waves).toEqual(DIFFICULTY[d].waves);
		// A copy: changing one level's list leaves the table alone.
		levelInfo(1).waves[0] = 99;
		expect(DIFFICULTY.normal.waves[0]).toBe(7);
	});

	it('power gets half a second shorter each level, depends on difficulty, and is never under 2 s', () => {
		expect([1, 2, 3, 4, 5].map((l) => levelInfo(l).powerTime)).toEqual([6, 5.5, 5, 4.5, 4]);
		expect(levelInfo(1, 'easy').powerTime).toBe(9);
		expect(levelInfo(1, 'hard').powerTime).toBe(3.5);
		expect(levelInfo(9).powerTime).toBe(2);
		for (const d of DIFFS) for (let l = 2; l < 60; l++) expect(levelInfo(l, d).powerTime, `${d} level ${l}`).toBeLessThanOrEqual(levelInfo(l - 1, d).powerTime);
		for (const d of DIFFS) for (let l = 1; l < 60; l++) expect(levelInfo(l, d).powerTime).toBeGreaterThanOrEqual(MIN_POWER_TIME);
		expect(MIN_POWER_TIME).toBe(2);
	});

	it('waiting ghosts leave at set times after a life starts, per difficulty, the same on every level', () => {
		expect(levelInfo(1, 'easy').releaseAt).toEqual([0, 3, 7, 11]);
		expect(levelInfo(1).releaseAt).toEqual([0, 2, 5, 8]);
		expect(levelInfo(1, 'hard').releaseAt).toEqual([0, 1, 3, 5]);
		for (const d of DIFFS) for (let l = 2; l <= 20; l++) expect(levelInfo(l, d).releaseAt).toEqual(DIFFICULTY[d].release);
		expect([DIFFICULTY.easy.lives, DIFFICULTY.normal.lives, DIFFICULTY.hard.lives]).toEqual([5, 3, 3]);
	});

	it('one bonus item per level for the first eight, each worth more than the last', () => {
		const pts = [1, 2, 3, 4, 5, 6, 7, 8].map((l) => levelInfo(l).bonus.points);
		expect(pts).toEqual([...pts].sort((a, b) => a - b));
		expect(new Set(pts).size).toBe(8);
		expect(levelInfo(20).bonus).toEqual(levelInfo(8).bonus);
		// One entry per drawing, each drawing once.
		expect(BONUS_ITEMS.map((b) => b.kind).sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
		expect(bonusItem(7).name).toBe('Rocket');
	});

	it('uses our own numbers where the first version left the classic tables', () => {
		const i = levelInfo(1);
		expect(i.waves.slice(0, 7)).not.toEqual([7, 20, 7, 20, 5, 20, 5]);
		expect([...CHAIN_POINTS]).not.toEqual([200, 400, 800, 1600]);
		expect(BONUS_ITEMS.map((b) => b.points).slice(0, 3)).not.toEqual([100, 300, 500]);
		expect([i.playerSpeed, i.ghostSpeed].map((s) => Math.round((s / 7) * 100))).not.toEqual([80, 75]);
		// The one extra life at 10,000 points is the first version's rule, kept on purpose.
		expect(EXTRA_LIFE_AT).toBe(10000);
	});
});
