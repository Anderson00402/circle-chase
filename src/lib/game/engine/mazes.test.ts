import { describe, expect, it } from 'vitest';
import { MAZE_DEFS, ORIGINAL_THEME, RETIRED_MAZE_DEFS, allMazes, buildMaze, flood, mazeById, mazeForLevel, retiredMazes, type MazeDef } from './mazes';
import { checkMaze, drawMaze, penLayout, type MazeRule } from './validate';
import { pathDistance, pathDistances } from './paths';
import { tunnelTiles } from './game';
import { DOOR, PATH, PEN, WALL } from '../types';

const EVERY_DEF: MazeDef[] = [...MAZE_DEFS, ...RETIRED_MAZE_DEFS];

/**
 * The mazes of the first, single-file version of the game, as that version wrote them: the left
 * half of each row (columns 0-9), mirrored for the right. `#` wall, `.` dot, `o` power dot,
 * `-` pen door, `_` pen, space open floor. Defaults there: exit [9,7], home [9,10], pen slots
 * [9,9] [9,10] [9,11], Guard line 10, banner row 13.
 */
const FIRST_VERSION = [
	{ id: 'neon', start: [9, 15], exit: [9, 7], home: [9, 9], pen: [[8, 9], [9, 9], [10, 9]], guardLine: 9, banner: 11, half: [
		'##########', '#o........', '#.##.#####', '#........#', '###.#.##.#', '###.#.##..', '###.#.###.', ' ...#.....',
		'#####.###-', ' .....##__', '#####.####', ' ...#.....', '###.#.####', '###.#....#', '###.#.##.#', '#.....##..',
		'#.##.#####', '#o........', '##########',
	] },
	{ id: 'rings-original', start: [9, 15], half: [
		'##########', '#o........', '#.###.####', '#.#.......', '#.#.#####.', '#.#.#.....', '#.#.#.#.##', '#.#...#...',
		'#.#.#.#.#-', '#.#.#.#.#_', ' ...#...#_', '#.#.#.#.#_', '#.#.#.#.##', '#.#...#...', '#.#.#.###.', '#.#.#.....',
		'#.#.##.###', '#.#.......', '#.#######.', '#o........', '##########',
	] },
	{ id: 'blocks', start: [9, 16], half: [
		'##########', '#o........', '#.##.#####', '#.##.#####', '#.........', '#.##.##.##', '#.##.##.##', '#.##......',
		'#.##.##.#-', '#.##.##.#_', ' ....##.#_', '#.##.##.#_', '#.##.##.##', '#.##......', '#.##.##.##', '#.##.##.##',
		'#.........', '#.##.#####', '#.##.#####', '#o........', '##########',
	] },
] as { id: string; start: [number, number]; exit?: [number, number]; home?: [number, number]; pen?: [number, number][]; guardLine?: number; banner?: number; half: string[] }[];

describe('mazes', () => {
	it('plays the three first-version mazes; the five before them are kept for old recordings', () => {
		expect(MAZE_DEFS.map((d) => d.id)).toEqual(['neon', 'rings-original', 'blocks']);
		expect(MAZE_DEFS.map((d) => d.name)).toEqual(['Neon', 'Rings', 'Blocks']);
		expect(RETIRED_MAZE_DEFS.map((d) => d.id)).toEqual(['plaza', 'rings', 'canyon', 'circuit', 'hedges']);
		expect(new Set(EVERY_DEF.map((d) => d.id)).size).toBe(EVERY_DEF.length);
		for (const d of EVERY_DEF) expect(d.theme, d.id).toEqual(ORIGINAL_THEME);
	});

	for (const def of EVERY_DEF) {
		it(`${def.id} follows the rules`, () => {
			const m = buildMaze(def);
			const problems = checkMaze(m, def.relax);
			expect(problems, problems.join('\n') + '\n' + drawMaze(m)).toEqual([]);
		});

		it(`${def.id}: tunnels are slow zones that wrap`, () => {
			const m = buildMaze(def);
			const tube = tunnelTiles(m);
			for (const y of m.tunnelRows) {
				expect(tube[y * m.W]).toBe(1);
				expect(tube[y * m.W + m.W - 1]).toBe(1);
				expect(pathDistance(m, [0, y], [m.W - 1, y])).toBe(1);
			}
		});
	}

	it('a maze is let off only the rules it really breaks, each with a reason', () => {
		for (const def of EVERY_DEF) {
			const m = buildMaze(def);
			for (const [rule, why] of Object.entries(def.relax ?? {}) as [MazeRule, string][]) {
				expect(why.length, `${def.id} ${rule}`).toBeGreaterThan(10);
				const rest = { ...def.relax };
				delete rest[rule];
				expect(checkMaze(m, rest).length, `${def.id} does not need ${rule}`).toBeGreaterThan(0);
			}
		}
		// The retired mazes keep every rule.
		for (const def of RETIRED_MAZE_DEFS) expect(def.relax, def.id).toBeUndefined();
	});

	for (const gh of FIRST_VERSION) {
		it(`${gh.id} is the first version's maze tile for tile`, () => {
			const rows = gh.half.map((h) => h + [...h.slice(0, 9)].reverse().join(''));
			const m = mazeById(gh.id);
			expect(m.id).toBe(gh.id);
			expect([m.W, m.H]).toEqual([19, rows.length]);
			const kind: Record<string, number> = { '#': WALL, '-': DOOR, _: PEN };
			rows.forEach((row, y) => [...row].forEach((c, x) => {
				const i = y * m.W + x;
				expect(m.tiles[i], `tile ${x},${y}`).toBe(kind[c] ?? PATH);
				// The start tile's dot is removed, as the first version did.
				const dot = x === gh.start[0] && y === gh.start[1] ? 0 : c === 'o' ? 2 : c === '.' ? 1 : 0;
				expect(m.dotsInit[i], `dot ${x},${y}`).toBe(dot);
			}));
			expect(m.start).toEqual(gh.start);
			expect(m.exit).toEqual(gh.exit ?? [9, 7]);
			expect(m.home).toEqual(gh.home ?? [9, 10]);
			expect(m.penSlots).toEqual(gh.pen ?? [[9, 9], [9, 10], [9, 11]]);
			expect(m.guardLine).toBe(gh.guardLine ?? 10);
			expect(m.bannerRow).toBe(gh.banner ?? 13);
			// The bonus sits in the middle of the banner row.
			expect(m.bonusTile).toEqual([9, m.bannerRow]);
		});
	}

	it('pen slots, home and exit come from the door unless the maze gives them', () => {
		const plaza = mazeById('plaza');
		expect(plaza.exit).toEqual([12, 6]);
		expect(plaza.home).toEqual([12, 3]);
		expect(plaza.penSlots).toEqual([[12, 3], [10, 3], [14, 3]]);
		expect(plaza.guardLine).toBeUndefined();
	});

	it('every maze has its own layout fingerprint, stable from build to build', () => {
		const prints = EVERY_DEF.map((d) => buildMaze(d).layout);
		expect(new Set(prints).size).toBe(EVERY_DEF.length);
		for (const p of prints) expect(p).toMatch(/^w\d+h\d+-[0-9a-f]{8}$/);
		// Built again from the same rows: the same text.
		expect(EVERY_DEF.map((d) => buildMaze({ ...d, rows: [...d.rows] }).layout)).toEqual(prints);
		expect([...allMazes(), ...retiredMazes()].map((m) => m.layout)).toEqual(prints);
		// Pinned values: if one of these changes, the maze changed and old clips no longer fit it.
		// The last five are the retired mazes and must never change.
		expect(prints).toMatchInlineSnapshot(`
			[
			  "w19h19-f5de202e",
			  "w19h21-2e4bf43a",
			  "w19h21-b0e0670b",
			  "w25h25-7415fef2",
			  "w23h25-d7c9ae0d",
			  "w25h27-c70b3413",
			  "w23h25-60910af8",
			  "w23h24-caab91d6",
			]
		`);
		// One wall tile turned into a path changes it.
		const rows = [...MAZE_DEFS[0].rows];
		const y = rows.findIndex((r) => r.includes('.#'));
		const x = rows[y].indexOf('.#') + 1;
		rows[y] = rows[y].slice(0, x) + '.' + rows[y].slice(x + 1);
		expect(buildMaze({ ...MAZE_DEFS[0], rows }).layout).not.toBe(prints[0]);
	});

	it('levels walk through the three mazes in order and then repeat', () => {
		expect([1, 2, 3, 4, 5, 6, 7].map((l) => mazeForLevel(l).id)).toEqual(['neon', 'rings-original', 'blocks', 'neon', 'rings-original', 'blocks', 'neon']);
		expect(mazeForLevel(0).id).toBe('neon');
		expect(allMazes().map((m) => m.id)).toEqual(MAZE_DEFS.map((d) => d.id));
		expect(retiredMazes().map((m) => m.id)).toEqual(RETIRED_MAZE_DEFS.map((d) => d.id));
		expect(mazeById('nope').id).toBe('neon');
		expect(mazeById('rings-original').W).toBe(19);
	});

	it('old recordings still find the mazes they were played on', () => {
		for (const d of RETIRED_MAZE_DEFS) expect(mazeById(d.id).layout).toBe(buildMaze(d).layout);
		expect(mazeById('rings').name).toBe('Rings');
		expect(mazeById('rings').W).toBe(23);
		// A recording that started on a retired maze crosses levels in the old order.
		expect([1, 2, 3, 4, 5, 6].map((l) => mazeForLevel(l, 'plaza').id)).toEqual(['plaza', 'rings', 'canyon', 'circuit', 'hedges', 'plaza']);
		expect(mazeForLevel(2, 'neon').id).toBe('rings-original');
		expect(mazeForLevel(2, 'nope').id).toBe('rings-original');
	});

	it('the validator catches broken mazes', () => {
		const def = RETIRED_MAZE_DEFS[0];
		const rows = def.rows.slice();
		// Close one tile of a corridor: makes two dead ends and breaks the symmetry.
		rows[1] = rows[1].slice(0, 3) + '#' + rows[1].slice(4);
		const problems = checkMaze(buildMaze({ ...def, rows }));
		expect(problems.some((p) => p.includes('dead end'))).toBe(true);
		expect(problems.some((p) => p.includes('symmetric'))).toBe(true);
	});

	it('the validator catches pen slots, home and exit given wrongly', () => {
		const neon = MAZE_DEFS[0];
		const problems = checkMaze(buildMaze({ ...neon, exit: [9, 6], home: [9, 8], penSlots: [[7, 9], [9, 9], [9, 9]], guardLine: 40 }), neon.relax);
		for (const want of ['exit is not next to the door', 'home is not a pen tile', 'pen slot 7,9 is not a pen tile', 'two pen slots share a tile', 'guard line 40 is off the board'])
			expect(problems.some((p) => p.includes(want)), want).toBe(true);
		// The first-version Rings pen is one tile wide: slots worked out from the door would land on walls.
		const rings = MAZE_DEFS[1];
		const derived = checkMaze(buildMaze({ ...rings, exit: undefined, home: undefined, penSlots: undefined }), rings.relax);
		expect(derived.some((p) => p.includes('is not a pen tile'))).toBe(true);
	});
});

describe('our own layouts', () => {
	// The middle every board used to share: a pen in the centre with the door on top, an empty ring
	// round it, a side tunnel at pen height between solid wings, the bonus right under the pen and
	// the start right under that.
	const CLASSIC_MIDDLE = [
		'#######################',
		'#o...................o#',
		'#.####.####.####.####.#',
		'#.####.####.####.####.#',
		'#.....................#',
		'#.#######.###.#######.#',
		'#.#######.###.#######.#',
		'#.....................#',
		'#####.#.#######.#.#####',
		'#####.#,,,,,,,,,#.#####',
		'#####.#,###-###,#.#####',
		',,,,,.,,#_____#,,.,,,,,',
		'#####.#,#_____#,#.#####',
		'#####.#,#######,#.#####',
		'#####.#,,,,B,,,,#.#####',
		'#####.#.#######.#.#####',
		'#.....................#',
		'#.####.####.####.####.#',
		'#.####.####.####.####.#',
		'#..........S..........#',
		'#.#######.###.#######.#',
		'#.#######.###.#######.#',
		'#o...................o#',
		'#######################',
	];

	it('the validator rejects the classic middle', () => {
		const problems = checkMaze(buildMaze({ ...RETIRED_MAZE_DEFS[4], rows: CLASSIC_MIDDLE }));
		expect(problems.some((p) => p.includes('runs past the pen'))).toBe(true);
		expect(problems.some((p) => p.includes('right below the pen'))).toBe(true);
		expect(problems.some((p) => p.includes('round the pen have dots'))).toBe(true);
	});

	// The first-version mazes are kept as they were drawn (all three share a middle pen), so this
	// holds for the mazes we designed for this game.
	it('pens, bonus tiles and starts differ from maze to maze', () => {
		const ms = retiredMazes();
		const pens = ms.map((m) => { const p = penLayout(m); return { mid: (p.top + p.bottom) / 2 / m.H, below: p.doorBelow, size: `${p.right - p.left}x${p.bottom - p.top}` }; });
		// Pens sit at clearly different heights, both door sides are used, and there is more than one pen shape.
		const heights = pens.map((p) => p.mid).sort((a, b) => a - b);
		expect(heights.at(-1)! - heights[0]).toBeGreaterThan(0.4);
		expect(new Set(pens.map((p) => p.below)).size).toBe(2);
		expect(new Set(pens.map((p) => p.size)).size).toBeGreaterThanOrEqual(3);
		const key = (p: [number, number], m: { W: number; H: number }) => `${Math.round((p[0] / m.W) * 10)},${Math.round((p[1] / m.H) * 10)}`;
		expect(new Set(ms.map((m) => key(m.bonusTile, m))).size).toBe(ms.length);
		expect(new Set(ms.map((m) => key(m.start, m))).size).toBeGreaterThanOrEqual(4);
	});
});

describe('pathDistances', () => {
	it('matches a plain flood over open floor and handles fractional positions', () => {
		for (const m of [...allMazes(), ...retiredMazes()]) {
			const a = pathDistances(m, m.start), b = flood(m, m.start, false);
			for (let i = 0; i < a.length; i++) if (m.tiles[i] === PATH) expect(a[i]).toBe(b[i]);
			expect(pathDistances(m, [m.start[0] + 0.3, m.start[1] - 0.2])[m.start[1] * m.W + m.start[0]]).toBe(0);
		}
	});

	it('gives -1 from a wall', () => {
		const m = mazeForLevel(1);
		expect(Math.max(...pathDistances(m, [0, 0]))).toBe(-1);
	});
});
