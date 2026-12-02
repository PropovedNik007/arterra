import { RAIL_HEIGHT, RAIL_WIDTH } from './contract.js';
import { line } from './shapes.js';

/** @typedef {'madder' | 'cream' | 'gold'} StitchTone */

/** Stitch grid: 23 columns of 10-unit cells, 96 rows. */
export const STITCH_CELL = 10;
export const STITCH_COLS = 23;
export const STITCH_ROWS = RAIL_HEIGHT / STITCH_CELL;
/** The centre column, the mirror axis of every motif. */
export const STITCH_MID = (STITCH_COLS - 1) / 2;
const X0 = (RAIL_WIDTH - STITCH_COLS * STITCH_CELL) / 2;
/** Stitch inset from its cell edges, and thread width. */
const INSET = 2;
const THREAD = 2.8;

/** Medallion radius in cells (|dx| + |dy|). */
const R = 9;
/**
 * Rows per repeat: three medallions per tile, so the runner tiles without a
 * seam. Each repeat is a three-row border band at its top, then a medallion
 * centred in the rest, with five empty rows above and below it.
 */
export const STITCH_PITCH = 32;
const BAND = 3;
/** Medallion centre rows in one tile, one per repeat. */
export const STITCH_CENTRES = Array.from(
	{ length: STITCH_ROWS / STITCH_PITCH },
	(_, k) => k * STITCH_PITCH + (STITCH_PITCH + BAND) / 2 - 0.5
);

/**
 * One tree-of-life sprig in quadrant cells (|dx|, |dy|) from a medallion
 * centre, mirrored into all four corners: a trunk growing out of the
 * medallion side, a pair of leaves and a bud.
 * @type {Array<[number, number]>}
 */
const SPRIG = [
	[5, 5],
	[6, 6],
	[7, 7],
	[8, 8],
	[6, 7],
	[5, 7],
	[7, 6],
	[7, 5],
	[9, 9],
	[8, 9],
	[9, 8]
];

/** @param {number} key @returns {[number, number]} column and row */
const cellOf = (key) => [key % STITCH_COLS, Math.floor(key / STITCH_COLS)];

/**
 * The embroidered cloth as a map of cells to thread colours, before any
 * path is drawn. Rows wrap around the tile, so it repeats seamlessly.
 * Exported for the pattern test.
 * @returns {Map<number, StitchTone>} keyed `row * STITCH_COLS + col`
 */
export function stitchCells() {
	/** @type {Map<number, StitchTone>} */
	const cells = new Map();
	/** Mirrored pair about the centre column. @param {number} dx @param {number} row @param {StitchTone} tone */
	const pair = (dx, row, tone) => {
		const r = ((row % STITCH_ROWS) + STITCH_ROWS) % STITCH_ROWS;
		for (const col of [STITCH_MID + dx, STITCH_MID - dx]) {
			if (col >= 0 && col < STITCH_COLS) cells.set(r * STITCH_COLS + col, tone);
		}
	};

	for (const cy of STITCH_CENTRES) {
		// Border band between medallions: a madder zigzag, mirrored about
		// the centre column, the same in every repeat.
		const top = cy - (STITCH_PITCH + BAND) / 2 + 0.5;
		for (let dx = 0; dx <= STITCH_MID; dx += 1) {
			const step = dx % 4;
			pair(dx, top + (step === 0 ? 0 : step === 2 ? 2 : 1), 'madder');
		}

		// Medallion, as concentric stepped diamonds: a madder band two
		// stitches wide, one cream ring, and a madder eight-armed star on a
		// small madder diamond around a 3 × 3 gold heart.
		for (let dy = -R; dy <= R; dy += 1) {
			for (let dx = 0; dx <= R - Math.abs(dy); dx += 1) {
				const d = dx + Math.abs(dy);
				const arm = dx === 0 || dy === 0 || dx === Math.abs(dy);
				const row = cy + dy;
				if (dx <= 1 && Math.abs(dy) <= 1) pair(dx, row, 'gold');
				else if (d >= R - 1) pair(dx, row, 'madder');
				else if (d === R - 3) pair(dx, row, 'cream');
				else if (d <= 2 || (d <= R - 5 && arm)) pair(dx, row, 'madder');
			}
		}

		for (const sy of [-1, 1]) {
			for (const [a, b] of SPRIG) pair(a, cy + sy * b, 'madder');
		}
		// Arrow tips at the side corners.
		pair(R + 1, cy, 'madder');
		pair(R + 2, cy, 'madder');
	}
	return cells;
}

/**
 * One X stitch as a single unbroken thread: the rising leg from the bottom
 * left, back along it to the centre, then the falling leg from the top left.
 * Retracing instead of jumping keeps it one subpath, so it draws leg by leg.
 * @param {number} col
 * @param {number} row
 * @returns {Array<[number, number]>}
 */
export function stitchWalk(col, row) {
	const x = X0 + col * STITCH_CELL;
	const y = row * STITCH_CELL;
	const lo = INSET;
	const hi = STITCH_CELL - INSET;
	const mid = STITCH_CELL / 2;
	return [
		[x + lo, y + hi],
		[x + hi, y + lo],
		[x + mid, y + mid],
		[x + lo, y + lo],
		[x + hi, y + hi]
	];
}

/**
 * Where the needle front reaches a cell, in user units: a shallow diagonal
 * running down the whole tile from the top left.
 * @param {number} col
 * @param {number} row
 */
export const stitchFront = (col, row) => (row + col / 2) * STITCH_CELL;
/** Stitches per shape, and how far along the front one group may reach. */
const GROUP = 4;
const FRONT_SLACK = 2 * STITCH_CELL;
/** Share of the duration the front takes to cross the tile, and each stitch. */
const SWEEP = 0.8;
const STITCH_LEN = 0.2;

/**
 * Cross-stitch (DIY): red and white stitches on black, like an Armenian
 * embroidered towel. Stepped diamond medallions in madder, three to a tile,
 * hold one cream ring and an eight-armed star around a gold heart;
 * tree-of-life sprigs grow from their sides and a zigzag band parts them.
 * Worked in by needles: a diagonal front sweeps down the whole tile from
 * the top left, a few stitches at a time, every X stitched leg by leg.
 * @returns {import('./contract.js').Rail}
 */
export function stitch() {
	const cells = stitchCells();
	/** @type {Map<StitchTone, number[]>} */
	const byTone = new Map();
	for (const [key, tone] of cells) {
		const keys = byTone.get(tone) ?? [];
		keys.push(key);
		byTone.set(tone, keys);
	}
	/** @param {number} key */
	const front = (key) => stitchFront(...cellOf(key));
	// The front sets off at the first stitch and ends at the last.
	const fronts = [...cells.keys()].map(front);
	const first = Math.min(...fronts);
	const span = Math.max(...fronts) - first;

	/** @type {import('./contract.js').RailShape[]} */
	const shapes = [];
	for (const [tone, keys] of byTone) {
		keys.sort((a, b) => front(a) - front(b) || a - b);
		for (let i = 0; i < keys.length;) {
			// A group stays on the front: it never reaches more than two
			// cells ahead of its first stitch.
			const group = [keys[i]];
			for (let j = i + 1; j < keys.length && group.length < GROUP; j += 1) {
				if (front(keys[j]) > front(keys[i]) + FRONT_SLACK) break;
				group.push(keys[j]);
			}
			i += group.length;
			shapes.push({
				d: group.map((key) => line(stitchWalk(...cellOf(key)))).join(''),
				tone,
				paint: 'stroke',
				width: THREAD,
				motion: 'draw',
				t: Math.round(((front(group[0]) - first) / span) * SWEEP * 100) / 100,
				len: STITCH_LEN
			});
		}
	}
	shapes.sort((a, b) => a.t - b.t);

	return { name: 'stitch', width: RAIL_WIDTH, height: RAIL_HEIGHT, duration: 2.6, shapes };
}
