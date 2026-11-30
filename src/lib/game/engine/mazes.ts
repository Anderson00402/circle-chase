import { DOOR, PATH, PEN, WALL, DIRS, type Maze, type MazeTheme } from '../types';
import type { MazeRule } from './validate';

/**
 * Maze definitions. All are original designs for this game.
 *
 * Each maze is drawn as text, one string per row:
 *   #  wall          .  dot           o  power dot      ,  open floor without a dot
 *   -  pen door      _  pen floor     S  player start   B  bonus tile (open floor, also the banner row)
 *   b  bonus tile that also carries a dot (the mazes from the first version have no empty floor
 *      on their banner row)
 * A row whose edge tiles are open is a tunnel row: it wraps around the left and right edges.
 * The door sits in the top or bottom wall of the pen; the tile outside it is where ghosts leave.
 * The pen's slots and home are worked out from the door (see `buildMaze`) unless the maze gives
 * them. `engine/validate.ts` checks every maze against the genre's rules (symmetric, no dead ends,
 * corridors one tile wide...) and against our own (no board reads as the classic middle) and runs
 * in the tests; a maze lists any rule it is allowed to break, with the reason, in `relax`.
 *
 * The game plays `MAZE_DEFS`, one per level. `RETIRED_MAZE_DEFS` are the mazes it played before;
 * they stay so stored recordings and replay clips that name them still draw on their own layout.
 */
export interface MazeDef {
	id: string;
	name: string;
	/** One line on the maze's character, for menus and docs. */
	about: string;
	rows: string[];
	theme: MazeTheme;
	/** Tile just outside the door where ghosts become active. Default: worked out from the door. */
	exit?: [number, number];
	/** Pen tile eaten ghosts return to. Default: worked out from the door. */
	home?: [number, number];
	/** Where the waiting ghosts sit, in release order after the first. Default: worked out from the door. */
	penSlots?: [number, number][];
	/** See `Maze.guardLine`. */
	guardLine?: number;
	/** Validator rules this maze may break, each with the reason in plain words. */
	relax?: Partial<Record<MazeRule, string>>;
}

/**
 * Every maze has the look of the first version of the game: neon blue outlines on black, pale
 * blue dots, white power dots. (Mirrored by `BOARD_COLORS` in render/renderer.ts.)
 */
export const ORIGINAL_THEME: MazeTheme = { bg: '#000000', wall: '#1c6cfc', wallGlow: '#1c6cfc', dot: '#b9cdf6', power: '#ffffff' };

/**
 * The three mazes of the first, single-file version of the game, tile for tile: the same walls,
 * dots, power dots, start, pen, exit, home, pen slots, Guard line and banner row. That version had
 * no bonus item; the bonus sits in the middle of its banner row, on the dot there.
 */
const FIRST_VERSION_RELAX: Partial<Record<MazeRule, string>> = {
	tunnelAtPen: 'kept as the first version drew it: a tunnel runs at pen height',
	bonusNextToPen: 'kept as the first version drew it: the banner row, where the bonus sits, is just below the pen',
	bonusOnDot: 'the first version had no bonus item and no empty floor on its banner row, so the bonus shares a tile with a dot'
};

export const MAZE_DEFS: MazeDef[] = [
	{
		id: 'neon',
		name: 'Neon',
		about: 'Three side tunnels and a wide pen with room for three ghosts side by side.',
		theme: ORIGINAL_THEME,
		exit: [9, 7], home: [9, 9], penSlots: [[8, 9], [9, 9], [10, 9]], guardLine: 9,
		relax: FIRST_VERSION_RELAX,
		rows: [
			'###################',
			'#o...............o#',
			'#.##.#########.##.#',
			'#........#........#',
			'###.#.##.#.##.#.###',
			'###.#.##...##.#.###',
			'###.#.###.###.#.###',
			',...#.........#...,',
			'#####.###-###.#####',
			',.....##___##.....,',
			'#####.#######.#####',
			',...#....b....#...,',
			'###.#.#######.#.###',
			'###.#....#....#.###',
			'###.#.##.#.##.#.###',
			'#.....##.S.##.....#',
			'#.##.#########.##.#',
			'#o...............o#',
			'###################',
		]
	},
	{
		id: 'rings-original',
		name: 'Rings',
		about: 'Nested rings round a narrow pen, one tunnel through the middle.',
		theme: ORIGINAL_THEME,
		exit: [9, 7], home: [9, 10], penSlots: [[9, 9], [9, 10], [9, 11]], guardLine: 10,
		relax: FIRST_VERSION_RELAX,
		rows: [
			'###################',
			'#o...............o#',
			'#.###.#######.###.#',
			'#.#.............#.#',
			'#.#.#####.#####.#.#',
			'#.#.#.........#.#.#',
			'#.#.#.#.###.#.#.#.#',
			'#.#...#.....#...#.#',
			'#.#.#.#.#-#.#.#.#.#',
			'#.#.#.#.#_#.#.#.#.#',
			',...#...#_#...#...,',
			'#.#.#.#.#_#.#.#.#.#',
			'#.#.#.#.###.#.#.#.#',
			'#.#...#..b..#...#.#',
			'#.#.#.###.###.#.#.#',
			'#.#.#....S....#.#.#',
			'#.#.##.#####.##.#.#',
			'#.#.............#.#',
			'#.#######.#######.#',
			'#o...............o#',
			'###################',
		]
	},
	{
		id: 'blocks',
		name: 'Blocks',
		about: 'Rows of small blocks with long straights, a narrow pen and one tunnel through the middle.',
		theme: ORIGINAL_THEME,
		exit: [9, 7], home: [9, 10], penSlots: [[9, 9], [9, 10], [9, 11]], guardLine: 10,
		relax: FIRST_VERSION_RELAX,
		rows: [
			'###################',
			'#o...............o#',
			'#.##.#########.##.#',
			'#.##.#########.##.#',
			'#.................#',
			'#.##.##.###.##.##.#',
			'#.##.##.###.##.##.#',
			'#.##...........##.#',
			'#.##.##.#-#.##.##.#',
			'#.##.##.#_#.##.##.#',
			',....##.#_#.##....,',
			'#.##.##.#_#.##.##.#',
			'#.##.##.###.##.##.#',
			'#.##.....b.....##.#',
			'#.##.##.###.##.##.#',
			'#.##.##.###.##.##.#',
			'#........S........#',
			'#.##.#########.##.#',
			'#.##.#########.##.#',
			'#o...............o#',
			'###################',
		]
	}
];

/** The mazes the game played before the first-version mazes came back, in their old level order. */
export const RETIRED_MAZE_DEFS: MazeDef[] = [
	{
		id: 'plaza',
		name: 'Plaza',
		about: 'Big city blocks and long straights, the pen tucked under the top edge: the calm first board.',
		theme: ORIGINAL_THEME,
		rows: [
			'#########################',
			'#o.....................o#',
			'#.####.###########.####.#',
			'#.####.###_____###.####.#',
			'#.####.###_____###.####.#',
			'#.####.#####-#####.####.#',
			'#.......................#',
			'#.####.#####.#####.####.#',
			'#.####.#####.#####.####.#',
			',.......................,',
			'#.####.##.#####.##.####.#',
			'#.####.##.#####.##.####.#',
			'#.####.##.#####.##.####.#',
			'#...........B...........#',
			'#.######.#######.######.#',
			'#.######.#######.######.#',
			'#.######.#######.######.#',
			'#.......................#',
			'#.####.#####.#####.####.#',
			'#.####.#####.#####.####.#',
			'#o..........S..........o#',
			'#.##########.##########.#',
			'#.##########.##########.#',
			'#.......................#',
			'#########################',
		]
	},
	{
		id: 'rings',
		name: 'Rings',
		about: 'Four loops round a deep pen, joined by a few spokes; easy to get boxed in on the outer ring.',
		theme: ORIGINAL_THEME,
		rows: [
			'#######################',
			'#o.........S.........o#',
			'#.#########.#########.#',
			'#.#.................#.#',
			'#.#.###.#######.###.#.#',
			'#.#.#.............#.#.#',
			'#.#.#.#####.#####.#.#.#',
			',.#.#.#.........#.#.#.,',
			'#.#.#.#.#######.#.#.#.#',
			'#.#.#.#....B....#.#.#.#',
			'#.#.#.#.#######.#.#.#.#',
			'#.#.#.#.#######.#.#.#.#',
			'#.......#######.......#',
			'#.#.#.#.#_____#.#.#.#.#',
			'#.#.#.#.#_____#.#.#.#.#',
			'#.#.#.#.#_____#.#.#.#.#',
			'#.#.#.#.###-###.#.#.#.#',
			',.#.#.#.........#.#.#.,',
			'#.#.#.##.#####.##.#.#.#',
			'#.#.#.............#.#.#',
			'#.#.#######.#######.#.#',
			'#.#.................#.#',
			'#.###.###########.###.#',
			'#o...................o#',
			'#######################',
		]
	},
	{
		id: 'canyon',
		name: 'Canyon',
		about: 'Tall channels with short bridges, a mesa in the middle and the pen sunk low; tunnels high and low.',
		theme: ORIGINAL_THEME,
		rows: [
			'#########################',
			'#o...###.........###...o#',
			'#.##.###.###.###.###.##.#',
			'#.##.###.###.###.###.##.#',
			',....###....S....###....,',
			'#.##.###.###.###.###.##.#',
			'#.##.###.###.###.###.##.#',
			'#.##.....###.###.....##.#',
			'#.##.###.###.###.###.##.#',
			'#.##.###.###.###.###.##.#',
			'#....###.........###....#',
			'#.##.###.#######.###.##.#',
			'#.##.###.#######.###.##.#',
			'#B##.....#######.....##,#',
			'#.##.###.#######.###.##.#',
			'#....###.........###....#',
			'#.##.###.###-###.###.##.#',
			'#.##.###.#_____#.###.##.#',
			'#....###.#_____#.###....#',
			'#.##.###.#_____#.###.##.#',
			'#.##.###.#######.###.##.#',
			'#.##.................##.#',
			',....###.###.###.###....,',
			'#.##.###.###.###.###.##.#',
			'#.##.###.###.###.###.##.#',
			'#o.....................o#',
			'#########################',
		]
	},
	{
		id: 'circuit',
		name: 'Circuit',
		about: 'A tight grid of short lanes with many crossings; the ghosts come out at the top edge.',
		theme: ORIGINAL_THEME,
		rows: [
			'#######################',
			'#o.........,.........o#',
			'#.##.######-######.##.#',
			'#.##.###_______###.##.#',
			'#.##.###_______###.##.#',
			'#.##.#############.##.#',
			'#.....................#',
			'#.##.##.###.###.##.##.#',
			'#.##.##.###.###.##.##.#',
			',.....................,',
			'#.##.##.###.###.##.##.#',
			'#.##.##.###.###.##.##.#',
			'#.##...............##.#',
			'#.##.##.###.###.##.##.#',
			'#.##.##.###.###.##.##.#',
			'#..........B..........#',
			'#.##.##.###.###.##.##.#',
			'#.##.##.###.###.##.##.#',
			',.......###.###.......,',
			'#.##.##.###.###.##.##.#',
			'#.##.##.###.###.##.##.#',
			'#......S.......,......#',
			'#.#####.###.###.#####.#',
			'#o...................o#',
			'#######################',
		]
	},
	{
		id: 'hedges',
		name: 'Hedges',
		about: 'A garden of long hedges with staggered gaps: straight runs, many T-crossings, tunnels high and low.',
		theme: ORIGINAL_THEME,
		rows: [
			'#######################',
			'#o...................o#',
			'#.##.######.######.##.#',
			'#.##.######.######.##.#',
			',..........B..........,',
			'#.#####.#######.#####.#',
			'#.#####.#######.#####.#',
			'#.....................#',
			'#.###.#####-#####.###.#',
			'#.###.##_______##.###.#',
			'#.....##_______##.....#',
			'#.##.#############.##.#',
			'#.##.#############.##.#',
			'#.....................#',
			'#.##.######.######.##.#',
			'#.##.######.######.##.#',
			'#.....................#',
			'#.#####.#######.#####.#',
			'#.#####.#######.#####.#',
			',..........S..........,',
			'#.##.######.######.##.#',
			'#.##.######.######.##.#',
			'#o...................o#',
			'#######################',
		]
	}
];

export function buildMaze(def: MazeDef): Maze {
	const rows = def.rows;
	const H = rows.length, W = rows[0].length;
	const tiles = new Uint8Array(W * H), dotsInit = new Uint8Array(W * H);
	let dotTotal = 0;
	let start: [number, number] | null = null, bonus: [number, number] | null = null, door: [number, number] | null = null;
	rows.forEach((row, y) => {
		if (row.length !== W) throw new Error(`maze ${def.id}: row ${y} is ${row.length} wide, expected ${W}`);
		[...row].forEach((c, x) => {
			const i = y * W + x;
			tiles[i] = c === '#' ? WALL : c === '-' ? DOOR : c === '_' ? PEN : PATH;
			if (c === '.' || c === 'o' || c === 'b') {
				dotsInit[i] = c === 'o' ? 2 : 1;
				dotTotal++;
			}
			if (c === 'S') start = [x, y];
			if (c === 'B' || c === 'b') bonus = [x, y];
			if (c === '-') door = [x, y];
		});
	});
	if (!start || !bonus || !door) throw new Error(`maze ${def.id}: needs S, B and a door`);
	const [dx, dy] = door as [number, number];
	const isPen = (x: number, y: number) => y >= 0 && y < H && tiles[y * W + x] === PEN;
	// The door opens on one side of the pen (above or below); ghosts leave through the other side.
	const inward = isPen(dx, dy + 1) ? 1 : isPen(dx, dy - 1) ? -1 : 0;
	if (!inward) throw new Error(`maze ${def.id}: the door has no pen above or below it`);
	// Home: the pen tile in the door's column farthest from the door. The two other waiting ghosts
	// sit on the same row, two tiles to each side (one tile in a narrow pen). A maze may give its own.
	let hy = dy + inward;
	while (isPen(dx, hy + inward)) hy += inward;
	const side = (s: number): [number, number] => (isPen(dx + 2 * s, hy) ? [dx + 2 * s, hy] : [dx + s, hy]);
	const penSlots: [number, number][] = def.penSlots ? def.penSlots.map(([x, y]) => [x, y]) : [[dx, hy], side(-1), side(1)];
	const tunnelRows: number[] = [];
	for (let y = 0; y < H; y++) if (tiles[y * W] !== WALL) tunnelRows.push(y);
	const b = bonus as [number, number];
	const maze: Maze = {
		id: def.id, name: def.name, W, H, tiles, dotsInit, dotTotal,
		start: start as [number, number], exit: def.exit ? [...def.exit] : [dx, dy - inward], home: def.home ? [...def.home] : [dx, hy], penSlots,
		tunnelRows, bannerRow: b[1], bonusTile: b, theme: def.theme,
		layout: layoutFingerprint(W, H, tiles)
	};
	if (def.guardLine !== undefined) maze.guardLine = def.guardLine;
	return maze;
}

/**
 * A short, stable text for a tile grid: its size plus a 32-bit FNV-1a hash of the tile kinds.
 * Only the walls, paths, pen and door count (not dots, start or colours), because those are what
 * a recorded replay must be drawn on.
 */
export function layoutFingerprint(W: number, H: number, tiles: Uint8Array): string {
	let h = 0x811c9dc5;
	const add = (b: number) => {
		h ^= b & 0xff;
		h = Math.imul(h, 0x01000193);
	};
	add(W);
	add(H);
	for (let i = 0; i < tiles.length; i++) add(tiles[i]);
	return `w${W}h${H}-${(h >>> 0).toString(16).padStart(8, '0')}`;
}

const cache = new Map<string, Maze>();
function built(def: MazeDef): Maze {
	let m = cache.get(def.id);
	if (!m) cache.set(def.id, (m = buildMaze(def)));
	return m;
}

const cycle = (defs: MazeDef[], level: number) => defs[(((Math.max(1, level) - 1) % defs.length) + defs.length) % defs.length];

/**
 * The maze for a level: one maze per level, in order, then round again. Mazes are immutable and shared.
 *
 * `sameRunAs` is for replays: the id of a maze seen earlier in the same recording. When it names a
 * retired maze, the recording was made while the old mazes were played, so the level is looked up
 * in the old order and a recording that crosses levels keeps drawing the boards it was played on.
 */
export function mazeForLevel(level: number, sameRunAs?: string): Maze {
	const retired = sameRunAs !== undefined && RETIRED_MAZE_DEFS.some((d) => d.id === sameRunAs);
	return built(cycle(retired ? RETIRED_MAZE_DEFS : MAZE_DEFS, level));
}

/** A maze by id, played or retired; falls back to the first maze for an unknown id (old recordings, typos). */
export function mazeById(id: string): Maze {
	return built(MAZE_DEFS.find((d) => d.id === id) ?? RETIRED_MAZE_DEFS.find((d) => d.id === id) ?? MAZE_DEFS[0]);
}

/** Every maze the game plays, in level order. */
export function allMazes(): Maze[] {
	return MAZE_DEFS.map(built);
}

/** The retired mazes, in their old level order (still drawn for old recordings). */
export function retiredMazes(): Maze[] {
	return RETIRED_MAZE_DEFS.map(built);
}

/** Steps from every walkable tile to (sx, sy), walking through the pen door. -1 where unreachable. */
export function flood(m: Maze, [sx, sy]: [number, number], throughPen = true): Int16Array {
	const dist = new Int16Array(m.W * m.H).fill(-1);
	const queue = [sy * m.W + sx];
	dist[queue[0]] = 0;
	for (let q = 0; q < queue.length; q++) {
		const x = queue[q] % m.W, y = (queue[q] / m.W) | 0;
		for (const d of DIRS) {
			const nx = (x + d.x + m.W) % m.W, ny = y + d.y;
			if (ny < 0 || ny >= m.H) continue;
			const i = ny * m.W + nx, t = m.tiles[i];
			if (t === WALL || dist[i] >= 0) continue;
			if (!throughPen && t !== PATH) continue;
			dist[i] = dist[queue[q]] + 1;
			queue.push(i);
		}
	}
	return dist;
}
