import { diamond, line, r1, rect, steppedDiamond } from './shapes.js';
import { RAIL_HEIGHT, RAIL_WIDTH } from './contract.js';

/** @typedef {import('./contract.js').RailShape} RailShape */
/** @typedef {[number, number]} Point */

/**
 * Latch hooks: a double square hook (a "ram's horn") growing outward from
 * `tip` along the unit direction `[ux, uy]`. A short stem leaves the tip, then
 * the hook on `side` (+1 or -1) turns sideways, outward again and curls back
 * towards the stem, a square spiral. Lengths are in units along the stem
 * (`u`) and across it (`v`).
 * @param {Point} tip
 * @param {Point} dir
 * @param {1 | -1} side
 * @param {{ stem: number, reach: number, rise: number, back: number, drop: number }} size
 */
function latch(tip, [ux, uy], side, { stem, reach, rise, back, drop }) {
	const [vx, vy] = [-uy * side, ux * side];
	/** @param {number} u @param {number} v @returns {Point} */
	const at = (u, v) => [tip[0] + u * ux + v * vx, tip[1] + u * uy + v * vy];
	return line([
		at(0, 0),
		at(stem, 0),
		at(stem, reach),
		at(stem + rise, reach),
		at(stem + rise, reach - back),
		at(stem + rise - drop, reach - back)
	]);
}

/**
 * Eight-pointed star: a square and the same square turned by 45 degrees.
 * @param {number} cx
 * @param {number} cy
 * @param {number} r Half the diagonal of each square.
 */
function star(cx, cy, r) {
	const a = r / Math.SQRT2;
	return diamond(cx, cy, r) + rect(cx - a, cy - a, 2 * a, 2 * a);
}

/** Rounds an entrance time to two decimals. @param {number} t */
const r2 = (t) => Math.round(t * 100) / 100;

/** Moves every `x y` pair of an M/L/Z path down by `dy`. @param {string} d @param {number} dy */
const shiftY = (d, dy) =>
	d.replace(/(-?\d*\.?\d+) (-?\d*\.?\d+)/g, (_, x, y) => `${x} ${r1(Number(y) + dy)}`);

/** Lowest and highest y of an M/L/Z path. @param {string} d */
function yRange(d) {
	const ys = [...d.matchAll(/-?\d*\.?\d+ (-?\d*\.?\d+)/g)].map((m) => Number(m[1]));
	return [Math.min(...ys), Math.max(...ys)];
}

/** Vertical distance between motif centres; six motifs fill one tile. */
export const HOOKS_PITCH = 160;
/** Centre of the first motif; the rest follow every `HOOKS_PITCH`. */
export const HOOKS_FIRST = HOOKS_PITCH / 2;
/** Border chain diamonds, tip to tip; forty per tile. */
export const HOOKS_CHAIN_PITCH = 24;
/**
 * Accent tones of the corner stars and side lozenges, one per motif in turn
 * down the column. Three tones over six motifs, so the cycle runs on across
 * the seam between tiles.
 */
export const HOOKS_ACCENTS = /** @type {const} */ (['gold', 'coral', 'field']);

/**
 * Hooked carpet medallions (About): a knotted runner on a dark umber ground,
 * two border bands of cream and madder diamonds between cream guard lines,
 * and down the field a column of large stepped medallions whose four points
 * end in latch hooks, alternating with small hooked crosses. Original, in the
 * vocabulary of Armenian dragon and eagle carpets.
 *
 * The tile repeats down the page, so everything is periodic over its height:
 * six motifs every 160 units (three medallions, three crosses), forty border
 * diamonds every 24, guard lines and ground full height, and any geometry
 * that crosses the top or bottom edge is repeated at the other edge.
 *
 * The first tile weaves in as one wave from top to bottom: the ground
 * unrolls, the guard lines draw and the border chains rise just ahead of the
 * motifs; each medallion opens from its heart outward (heart, cross, inner
 * diamond, the cream ring) and last draws its hooks out of each point and
 * sets its corner stars.
 * @returns {import('./contract.js').Rail}
 */
export function hooks() {
	const W = RAIL_WIDTH;
	const H = RAIL_HEIGHT;
	const cx = W / 2;
	/** @type {RailShape[]} */
	const shapes = [];

	// The knotted ground, unrolled from the top just ahead of the motifs.
	shapes.push({
		d: rect(4, 0, W - 8, H),
		tone: 'umber',
		paint: 'fill',
		motion: 'unroll',
		t: 0,
		len: 0.5
	});

	// Guard lines: outer and inner edges of both border bands, edge to edge.
	const guards = [6, 32, W - 32, W - 6];
	shapes.push({
		d: guards
			.map((x) =>
				line([
					[x, 0],
					[x, H]
				])
			)
			.join(''),
		tone: 'cream',
		paint: 'stroke',
		width: 1.6,
		motion: 'draw',
		t: 0.02,
		len: 0.7
	});

	// Border chains: diamonds tip to tip down the middle of each band,
	// alternating cream and madder (an even count per tile), in groups of
	// four that rise together as the wave passes.
	const pitch = HOOKS_CHAIN_PITCH;
	const bands = [19, W - 19];
	const perGroup = 4;
	for (let group = 0; group * pitch * perGroup < H; group += 1) {
		/** @type {Record<'cream' | 'madder' | 'umber', string[]>} */
		const parts = { cream: [], madder: [], umber: [] };
		for (let i = 0; i < perGroup; i += 1) {
			const k = group * perGroup + i;
			const y = k * pitch + pitch / 2;
			if (y > H) break;
			const tone = k % 2 ? 'madder' : 'cream';
			for (const x of bands) {
				parts[tone].push(diamond(x, y, 8, 10.5));
				// Each cream diamond keeps a dark eye, a knot of the ground.
				if (tone === 'cream') parts.umber.push(diamond(x, y, 3, 4.5));
			}
		}
		const t = r2(0.03 + ((group * pitch * perGroup) / H) * 0.6);
		for (const tone of /** @type {const} */ (['cream', 'madder', 'umber'])) {
			if (parts[tone].length) {
				shapes.push({ d: parts[tone].join(''), tone, paint: 'fill', motion: 'rise', t, len: 0.16 });
			}
		}
	}

	/** Entrance time for a layer of a motif centred at `cy`, `offset` later. */
	/** @param {number} cy @param {number} offset */
	const when = (cy, offset) =>
		Math.min(0.9, r2(0.08 + ((cy - HOOKS_FIRST) / (H - 2 * HOOKS_FIRST)) * 0.5 + offset));

	// A column of medallions with a hooked cross between each pair; the
	// accents cycle through three tones motif by motif.
	for (let m = 0; HOOKS_FIRST + m * HOOKS_PITCH < H; m += 1) {
		const cy = HOOKS_FIRST + m * HOOKS_PITCH;
		const accent = HOOKS_ACCENTS[m % HOOKS_ACCENTS.length];
		if (m % 2 === 0) medallion(cy, accent);
		else cross(cy, accent);
	}

	/**
	 * Large hooked medallion: cream stepped ring, madder inner diamond, indigo
	 * heart, gold cross, latch hooks on the four points and four
	 * eight-pointed stars in the field corners.
	 * @param {number} cy
	 * @param {import('./contract.js').RailTone} accent
	 */
	function medallion(cy, accent) {
		const steps = 5;
		const sx = 10;
		const sy = 12;
		const rx = steps * sx;
		const ry = steps * sy;
		const hookSize = { stem: 9, reach: 17, rise: 17, back: 11, drop: 8 };
		// Painted back to front, but opened from the heart outward.
		shapes.push(
			{
				d: steppedDiamond(cx, cy, steps, sx, sy),
				tone: 'madder',
				paint: 'fill',
				motion: 'bloom',
				t: when(cy, 0.08),
				len: 0.22
			},
			{
				d: steppedDiamond(cx, cy, 3, 10, 12),
				tone: 'umber',
				paint: 'fill',
				motion: 'bloom',
				t: when(cy, 0.05),
				len: 0.2
			},
			{
				d: steppedDiamond(cx, cy, 2, 9, 11),
				tone: 'indigo',
				paint: 'fill',
				motion: 'bloom',
				t: when(cy, 0),
				len: 0.2
			},
			{
				d: rect(cx - 2.5, cy - 9, 5, 18) + rect(cx - 9, cy - 2.5, 18, 5),
				tone: 'gold',
				paint: 'fill',
				motion: 'bloom',
				t: when(cy, 0.03),
				len: 0.18
			},
			{
				d: steppedDiamond(cx, cy, steps, sx, sy),
				tone: 'cream',
				paint: 'stroke',
				width: 6,
				motion: 'bloom',
				t: when(cy, 0.12),
				len: 0.22
			}
		);
		/** @type {Array<[Point, Point]>} */
		const points = [
			[
				[cx, cy - ry],
				[0, -1]
			],
			[
				[cx + rx, cy],
				[1, 0]
			],
			[
				[cx, cy + ry],
				[0, 1]
			],
			[
				[cx - rx, cy],
				[-1, 0]
			]
		];
		// One shape per curl: the dash restarts on every subpath anyway, and
		// separate shapes keep each hook's own length.
		for (const [tip, dir] of points) {
			for (const side of /** @type {const} */ ([1, -1])) {
				shapes.push({
					d: latch(tip, dir, side, hookSize),
					tone: 'cream',
					paint: 'stroke',
					width: 5,
					motion: 'draw',
					t: when(cy, 0.18),
					len: 0.22
				});
			}
		}
		// Eight-pointed stars in the field corners, each blooming in place.
		const corner = { x: rx + 10, y: ry - 6 };
		for (const [sxn, syn] of [
			[-1, -1],
			[1, -1],
			[-1, 1],
			[1, 1]
		]) {
			shapes.push({
				d: star(cx + sxn * corner.x, cy + syn * corner.y, 10),
				tone: accent,
				paint: 'fill',
				motion: 'bloom',
				t: when(cy, 0.24),
				len: 0.16
			});
		}
	}

	/**
	 * Small hooked cross between medallions: an indigo cross whose arms end in
	 * ink anchor hooks curling back towards the centre, flanked by hooked
	 * lozenges in the motif's accent.
	 * @param {number} cy
	 * @param {import('./contract.js').RailTone} accent
	 */
	function cross(cy, accent) {
		const arm = 28;
		const half = 6;
		shapes.push({
			d:
				rect(cx - half, cy - arm, half * 2, arm * 2) + rect(cx - arm, cy - half, arm * 2, half * 2),
			tone: 'indigo',
			paint: 'fill',
			motion: 'bloom',
			t: when(cy, 0),
			len: 0.2
		});
		/** @type {Array<[Point, Point]>} */
		const arms = [
			[
				[cx, cy - arm],
				[0, -1]
			],
			[
				[cx + arm, cy],
				[1, 0]
			],
			[
				[cx, cy + arm],
				[0, 1]
			],
			[
				[cx - arm, cy],
				[-1, 0]
			]
		];
		const hookSize = { stem: 3, reach: 13, rise: -11, back: 5, drop: 0 };
		shapes.push({
			d: arms
				.flatMap(([tip, dir]) =>
					/** @type {const} */ ([1, -1]).map((side) => latch(tip, dir, side, hookSize))
				)
				.join(''),
			tone: 'ink',
			paint: 'stroke',
			width: 4.5,
			motion: 'draw',
			t: when(cy, 0.1),
			len: 0.22
		});
		shapes.push({
			d: diamond(cx, cy, 5, 5),
			tone: 'gold',
			paint: 'fill',
			motion: 'bloom',
			t: when(cy, 0.08),
			len: 0.14
		});
		// Hooked lozenges on both sides: a small diamond with a latch hook
		// pair growing from its top and bottom points.
		for (const x of [cx - 64, cx + 64]) {
			shapes.push({
				d: diamond(x, cy, 9, 13),
				tone: accent,
				paint: 'fill',
				motion: 'bloom',
				t: when(cy, 0.05),
				len: 0.18
			});
		}
		const small = { stem: 3, reach: 11, rise: 9, back: 5, drop: 0 };
		shapes.push({
			d: [cx - 64, cx + 64]
				.flatMap((x) =>
					[
						/** @type {[Point, Point]} */ ([
							[x, cy - 13],
							[0, -1]
						]),
						/** @type {[Point, Point]} */ ([
							[x, cy + 13],
							[0, 1]
						])
					].flatMap(([tip, dir]) =>
						/** @type {const} */ ([1, -1]).map((side) => latch(tip, dir, side, small))
					)
				)
				.join(''),
			tone: accent,
			paint: 'stroke',
			width: 4,
			motion: 'draw',
			t: when(cy, 0.12),
			len: 0.2
		});
	}

	// Seam: geometry that leaves the tile at one edge comes back in at the
	// other, so the repeated tiles join without a cut. A copy at the bottom
	// enters with the end of the wave, one at the top with its start.
	for (const shape of [...shapes]) {
		const [top, bottom] = yRange(shape.d);
		const len = shape.len ?? 0.3;
		if (top < 0) {
			shapes.push({
				...shape,
				d: shiftY(shape.d, H),
				t: Math.min(0.9, r2(1 - len), r2(shape.t + 0.6))
			});
		}
		if (bottom > H) {
			shapes.push({ ...shape, d: shiftY(shape.d, -H), t: Math.max(0.01, r2(shape.t - 0.6)) });
		}
	}

	return { name: 'hooks', width: W, height: H, duration: 2.6, shapes };
}
