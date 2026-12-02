import { r1 } from './shapes.js';
import { RAIL_HEIGHT, RAIL_WIDTH } from './contract.js';

/** @typedef {import('./contract.js').RailShape} RailShape */
/** @typedef {import('./contract.js').RailTone} RailTone */

/**
 * The weave is a grid of square cells, one weft pass tall and a few warp
 * threads wide: 30 columns and 120 rows of 8 units. Every stepped edge in the
 * rail is a whole number of cells, so all forms share one 45° stair.
 */
const COLS = 30;
const CELL_W = RAIL_WIDTH / COLS;
const ROWS = 120;
const CELL_H = RAIL_HEIGHT / ROWS;
/**
 * Rows from one central medallion to the next (240 units). It divides the
 * tile into four, an even count, so the two colourways keep alternating
 * across the seam where the runner repeats the tile.
 */
const PITCH = 30;
/** Steps from a medallion's centre to the frame line between neighbours. */
const REACH = PITCH / 2 - 1;
/** Weft rows per shuttle pass. */
const PASS_ROWS = 2;
/** Start of the last pass, leaving room for the lowest details to bloom. */
const LAST_PASS = 0.7;
/** Length of one shuttle pass. */
const PASS_LEN = 0.1;

/**
 * Start of the pass that weaves `row`: the passes run evenly down the whole
 * tile, so the first tile weaves in as one top-to-bottom wave.
 * @param {number} row
 */
const passStart = (row) => {
	const first = row - (row % PASS_ROWS);
	return Math.round(((LAST_PASS * first) / (ROWS - PASS_ROWS)) * 1000) / 1000;
};

/**
 * @typedef {object} Colourway
 * @property {RailTone} field The medallion's ground.
 * @property {RailTone} teethV Teeth hanging from the top and standing on the bottom.
 * @property {RailTone} teethH Teeth pointing in from the side tips.
 * @property {RailTone} centre The square at the heart.
 * @property {RailTone} heart A smaller square inside it.
 * @property {RailTone} head The stepped finials above and below.
 */

/**
 * Two counterchanged colourways. Cream, the heading colour, is kept to the
 * small hearts so the runner never outshines the text beside it.
 * @type {Record<'indigo' | 'gold', Colourway>}
 */
const COLOURWAYS = {
	indigo: {
		field: 'indigo',
		teethV: 'gold',
		teethH: 'madder',
		centre: 'madder',
		heart: 'cream',
		head: 'gold'
	},
	gold: {
		field: 'gold',
		teethV: 'umber',
		teethH: 'madder',
		centre: 'indigo',
		heart: 'cream',
		head: 'indigo'
	}
};

/**
 * A medallion of the staggered lattice: either in the central column or a
 * half cut by the left or right selvedge, centred on the row boundary `row`
 * (which may lie outside the tile for the copies that wrap across the seam).
 * @typedef {object} Medallion
 * @property {-1 | 0 | 1} side 0 central, -1 left edge, 1 right edge.
 * @property {number} row
 * @property {Colourway} colours
 */

/**
 * Stepped distance from a cell to a medallion's centre, counted in whole
 * steps: `du` across, `dv` down, both 0 for the cells touching the centre
 * (so every form has a flat top two cells wide, as in a woven kilim).
 * @param {Medallion} m
 * @param {number} col
 * @param {number} row
 */
function stepsFrom(m, col, row) {
	const du = m.side === 0 ? Math.abs(col - 14.5) - 0.5 : m.side < 0 ? col : COLS - 1 - col;
	const dv = Math.abs(row + 0.5 - m.row) - 0.5;
	return { du, dv, d: du + dv };
}

/**
 * Stepped kilim medallions (Sport): a staggered lattice of gul, stacked like
 * rounds of a bout. Large stepped hexagons in two colourways run down the
 * centre, half medallions are cut by both selvedges between them, and a
 * continuous madder zig-zag frame wraps each one over an umber ground, tied
 * to the frame by small stepped heads. The lattice is periodic: medallions one
 * pitch above and below the tile are part of it, so the frame, the half
 * medallions and the colourways run on unbroken where the tile repeats.
 * Woven pass by pass from the top: each pass of two weft rows sweeps in from
 * alternating sides like the shuttle, and each medallion's teeth and centre
 * bloom once its rows are in.
 * @returns {import('./contract.js').Rail}
 */
export function steps() {
	/** @param {number} k */
	const odd = (k) => ((k % 2) + 2) % 2 === 1;
	/** @type {Medallion[]} */
	const medallions = [];
	// One pitch of copies above and below the tile, so cells near the seam
	// find their true nearest medallion.
	for (let k = -1; k * PITCH <= ROWS + PITCH; k += 1) {
		medallions.push({
			side: 0,
			row: PITCH / 2 + k * PITCH,
			colours: odd(k) ? COLOURWAYS.gold : COLOURWAYS.indigo
		});
		for (const side of /** @type {const} */ ([-1, 1])) {
			medallions.push({
				side,
				row: k * PITCH,
				colours: odd(k) ? COLOURWAYS.indigo : COLOURWAYS.gold
			});
		}
	}

	/**
	 * The medallion a cell belongs to (the nearest one in steps) and the
	 * cell's stepped distances from it.
	 * @param {number} col
	 * @param {number} row
	 */
	const owner = (col, row) => {
		let best = { m: medallions[0], ...stepsFrom(medallions[0], col, row) };
		for (const m of medallions) {
			// Each half medallion only reaches its own half of the runner.
			if (m.side === (col < COLS / 2 ? 1 : -1)) continue;
			const s = stepsFrom(m, col, row);
			if (s.d < best.d) best = { m, ...s };
		}
		return best;
	};

	/**
	 * Woven tone of a cell, or null for the umber ground: the frame is the
	 * stair where two medallions are equally far plus one step towards the
	 * central one (two cells per row, so the zig-zag never breaks into
	 * corner-touching dots), the stepped hexagon is the medallion's field,
	 * and a small stepped head on a stem rises from its flat top and bottom
	 * towards the frame's corners.
	 * @param {number} col
	 * @param {number} row
	 * @returns {RailTone | null}
	 */
	const woven = (col, row) => {
		const { m, du, dv, d } = owner(col, row);
		if (d >= REACH || (d === REACH - 1 && m.side === 0)) return 'madder';
		if (d <= 9 && dv <= 6) return m.colours.field;
		const head = /** @type {Record<number, number>} */ ({ 7: 0, 8: 1, 9: 2, 10: 1, 11: 0 })[dv];
		if (head !== undefined && du <= head) return m.colours.head;
		return null;
	};

	/**
	 * Detail tone of a cell inside medallion `m`, or null: four stepped teeth
	 * pointing at the centre, and the centre square with its heart.
	 * @param {Medallion} m
	 * @param {'teeth' | 'centre'} part
	 * @param {number} col
	 * @param {number} row
	 * @returns {RailTone | null}
	 */
	const detail = (m, part, col, row) => {
		const { du, dv } = stepsFrom(m, col, row);
		if (part === 'centre') {
			if (du <= 0 && dv <= 0) return m.colours.heart;
			if (du <= 1 && dv <= 1) return m.colours.centre;
			return null;
		}
		if (dv >= 2 && dv <= 5 && du <= dv - 2) return m.colours.teethV;
		if (du >= 4 + 2 * dv && du <= 8 - dv) return m.colours.teethH;
		return null;
	};

	/**
	 * Path of a set of cells: runs along each row, with identical runs in
	 * consecutive rows merged into one rectangle.
	 * @param {Array<[number, number]>} cells [col, row] pairs.
	 */
	const cellsPath = (cells) => {
		/** @type {Map<number, number[]>} */
		const byRow = new Map();
		for (const [c, r] of cells) byRow.set(r, [...(byRow.get(r) ?? []), c]);
		/** @type {Map<string, { r0: number, r1: number }>} */
		const open = new Map();
		/** @type {Array<{ c0: number, c1: number, r0: number, r1: number }>} */
		const done = [];
		const rows = [...byRow.keys()].sort((a, b) => a - b);
		for (const r of rows) {
			const cs = (byRow.get(r) ?? []).sort((a, b) => a - b);
			/** @type {string[]} */
			const runs = [];
			for (let i = 0; i < cs.length;) {
				let j = i;
				while (j + 1 < cs.length && cs[j + 1] === cs[j] + 1) j += 1;
				runs.push(`${cs[i]}:${cs[j]}`);
				i = j + 1;
			}
			for (const [key, span] of open) {
				if (span.r1 !== r - 1 || !runs.includes(key)) {
					const [c0, c1] = key.split(':').map(Number);
					done.push({ c0, c1, ...span });
					open.delete(key);
				}
			}
			for (const key of runs) {
				const span = open.get(key);
				if (span) span.r1 = r;
				else open.set(key, { r0: r, r1: r });
			}
		}
		for (const [key, span] of open) {
			const [c0, c1] = key.split(':').map(Number);
			done.push({ c0, c1, ...span });
		}
		return done
			.map(({ c0, c1, r0, r1: rEnd }) => {
				const x0 = r1(c0 * CELL_W);
				const x1 = r1((c1 + 1) * CELL_W);
				const y0 = r1(r0 * CELL_H);
				// Half a unit of overlap downwards hides seams between passes.
				const y1 = r1(Math.min(RAIL_HEIGHT, (rEnd + 1) * CELL_H + 0.5));
				return `M${x0} ${y0}H${x1}V${y1}H${x0}Z`;
			})
			.join('');
	};

	/** @type {RailShape[]} */
	const ground = [];
	/** @type {RailShape[]} */
	const weave = [];
	/** @type {RailShape[]} */
	const details = [];

	// The weave: passes of two rows, evenly down the whole tile. Each pass
	// sweeps in from the side opposite to the last, umber ground and coloured
	// runs together.
	let pass = 0;
	for (let row = 0; row < ROWS; pass += 1) {
		const end = Math.min(ROWS, row + PASS_ROWS);
		const motion = pass % 2 ? 'sweep-right' : 'sweep-left';
		const t = passStart(row);
		/** @type {Map<RailTone, Array<[number, number]>>} */
		const runs = new Map();
		for (let r = row; r < end; r += 1) {
			for (let c = 0; c < COLS; c += 1) {
				const tone = woven(c, r);
				if (tone) runs.set(tone, [...(runs.get(tone) ?? []), [c, r]]);
			}
		}
		ground.push({
			d: cellsPath(
				Array.from({ length: (end - row) * COLS }, (_, i) => [i % COLS, row + Math.floor(i / COLS)])
			),
			tone: 'umber',
			paint: 'fill',
			motion,
			t,
			len: PASS_LEN
		});
		for (const [tone, cells] of runs) {
			weave.push({ d: cellsPath(cells), tone, paint: 'fill', motion, t, len: PASS_LEN });
		}
		row = end;
	}

	// Details bloom once the pass under a medallion's lowest tooth is in:
	// first the teeth, flying out from the centre, then the centre square. A
	// medallion cut by the seam blooms as two pieces, one at each end.
	for (const m of medallions) {
		const cols = m.side === 0 ? [4, 25] : m.side < 0 ? [0, 11] : [18, 29];
		for (const part of /** @type {const} */ (['teeth', 'centre'])) {
			/** @type {Map<RailTone, Array<[number, number]>>} */
			const byTone = new Map();
			let lowest = -1;
			for (let r = Math.max(0, m.row - 8); r < Math.min(ROWS, m.row + 8); r += 1) {
				for (let c = cols[0]; c <= cols[1]; c += 1) {
					const tone = detail(m, part, c, r);
					if (!tone) continue;
					byTone.set(tone, [...(byTone.get(tone) ?? []), [c, r]]);
					lowest = r;
				}
			}
			if (lowest < 0) continue;
			const lag = PASS_LEN + (part === 'teeth' ? 0 : 0.06);
			const t = Math.round((passStart(lowest) + lag) * 1000) / 1000;
			for (const [tone, cells] of byTone) {
				details.push({ d: cellsPath(cells), tone, paint: 'fill', motion: 'bloom', t, len: 0.14 });
			}
		}
	}

	return {
		name: 'steps',
		width: RAIL_WIDTH,
		height: RAIL_HEIGHT,
		duration: 2.6,
		shapes: [...ground, ...weave, ...details]
	};
}
