import { diamond, line, r1 } from './shapes.js';
import { RAIL_HEIGHT, RAIL_WIDTH } from './contract.js';

/** @typedef {import('./contract.js').RailShape} RailShape */
/** @typedef {import('./contract.js').RailTone} RailTone */

/**
 * Plait geometry: three strands per plait, one full twist every `PERIOD`.
 * The runner repeats the tile down the page, so `PERIOD` divides
 * RAIL_HEIGHT and each strand leaves the bottom edge exactly where it
 * enters the top, over or under as before.
 */
const PERIOD = 96;
const AMPLITUDE = 14;
const STRAND = 7;
/** Clear space between an under strand's rounded end and the strand above it. */
const CLEARANCE = 2.6;
/** Axes of the two plaits, mirrored about the centre line. */
const PLAIT_X = 30;
/**
 * Strands run this far past the top and bottom edges, beyond their round
 * caps, so the clipped tile shows exactly what a continuous cord would.
 */
const BLEED = 8;

/**
 * Rosette tiles down the centre: `PITCH` divides RAIL_HEIGHT into an even
 * number of tiles, so ring and square keep alternating across the seam.
 * `TILE` is the half-size; tile ornaments are drawn at `TILE / 46` scale.
 */
const PITCH = 120;
const TILE = 43;
const FIRST = PITCH / 2;
const S = TILE / 46;

/**
 * Entrance pacing over the whole tile: the plaits' leading strand reaches
 * height `y` at `PACE * y / RAIL_HEIGHT` of the duration, each strand a
 * little behind the one before (`STRAND_T`), so they visibly weave. Strands
 * are broken into runs, and each run is drawn as the strand reaches it: a
 * stroke with several subpaths restarts its dash on every subpath and would
 * draw them all at once.
 */
const PACE = 0.82;
const STRAND_T = [0, 0.04, 0.08];

/** Time (0–1) at which the plaits' leading strand reaches `y`. @param {number} y */
const along = (y) => (PACE * Math.min(RAIL_HEIGHT, Math.max(0, y))) / RAIL_HEIGHT;

/** Two-decimal time, clamped to the contract's 0–0.9. @param {number} t */
const at = (t) => Math.min(0.9, Math.max(0, Math.round(t * 100) / 100));

/**
 * Horizontal offset of a strand from its plait's axis at angle `theta`: a
 * sine pulled towards a triangle wave, so strands cross on long diagonals
 * and turn tightly at the edges, like pulled cord rather than a soft wave.
 * @param {number} theta
 */
function wave(theta) {
	const k = 0.93;
	return Math.asin(k * Math.sin(theta)) / Math.asin(k);
}

/**
 * One three-strand plait down the axis `bx`. Each strand breaks where it
 * passes under another, so the plait reads over, under, over: in a plait the
 * outer strand always folds over the middle one, so at every crossing the
 * strand heading towards the axis is on top. Returns, per strand, its visible
 * runs as smooth cubic paths with the height each run starts at.
 * @param {number} bx
 * @param {number} phase
 * @returns {Array<Array<{ d: string, y0: number, y1: number }>>}
 */
function plait(bx, phase) {
	const H = RAIL_HEIGHT;
	const omega = (2 * Math.PI) / PERIOD;
	/** @param {number} k @param {number} y */
	const x = (k, y) => bx + AMPLITUDE * wave(omega * y + phase + (2 * Math.PI * k) / 3);
	/** @param {number} k @param {number} y */
	const slope = (k, y) => (x(k, y + 0.05) - x(k, y - 0.05)) / 0.1;

	/** @type {Array<Array<[number, number]>>} Gaps in y, per strand. */
	const gaps = [[], [], []];
	const step = 0.5;
	for (let a = 0; a < 3; a += 1) {
		for (let b = a + 1; b < 3; b += 1) {
			for (let y = -2 * PERIOD; y < H + 2 * PERIOD; y += step) {
				const d0 = x(a, y) - x(b, y);
				const d1 = x(a, y + step) - x(b, y + step);
				if (d0 === 0 || Math.sign(d0) === Math.sign(d1)) continue;
				const yc = y + (step * d0) / (d0 - d1);
				const xc = x(a, yc);
				const under = slope(a, yc) * (xc - bx) < 0 ? b : a;
				// Arc length to clear the over strand, converted to a span in y.
				const reach = (STRAND + CLEARANCE) / Math.sqrt(1 + slope(under, yc) ** 2);
				gaps[under].push([yc - reach, yc + reach]);
			}
		}
	}

	return gaps.map((cuts, k) => {
		cuts.sort((p, q) => p[0] - q[0]);
		/** @type {Array<[number, number]>} */
		const runs = [];
		let from = -2 * PERIOD;
		for (const [g0, g1] of cuts) {
			if (g0 > from) runs.push([from, g0]);
			from = Math.max(from, g1);
		}
		runs.push([from, H + 2 * PERIOD]);
		// Keep what reaches the box, cut just past its edges: the run that
		// leaves the bottom is the same cord as the one entering the top.
		return runs
			.map(
				([y0, y1]) =>
					/** @type {[number, number]} */ ([Math.max(y0, -BLEED), Math.min(y1, H + BLEED)])
			)
			.filter(([y0, y1]) => y1 - y0 > 1)
			.map(([y0, y1]) => {
				// Hermite curves from the exact tangent, a few per run.
				const n = Math.max(1, Math.ceil((y1 - y0) / 13));
				const dy = (y1 - y0) / n;
				let d = `M${r1(x(k, y0))} ${r1(y0)}`;
				for (let i = 0; i < n; i += 1) {
					const ya = y0 + i * dy;
					const yb = ya + dy;
					d +=
						`C${r1(x(k, ya) + (slope(k, ya) * dy) / 3)} ${r1(ya + dy / 3)} ` +
						`${r1(x(k, yb) - (slope(k, yb) * dy) / 3)} ${r1(yb - dy / 3)} ` +
						`${r1(x(k, yb))} ${r1(yb)}`;
				}
				return { d, y0, y1 };
			});
	});
}

/** Full circle as two arcs. @param {number} cx @param {number} cy @param {number} r */
function circle(cx, cy, r) {
	return `M${r1(cx - r)} ${r1(cy)}A${r} ${r} 0 1 0 ${r1(cx + r)} ${r1(cy)}A${r} ${r} 0 1 0 ${r1(cx - r)} ${r1(cy)}Z`;
}

/**
 * Almond petal pointing along `angle`: its base `from` the centre, its tip
 * `to` the centre, at most about `half` wide on either side.
 * @param {number} cx
 * @param {number} cy
 * @param {number} angle
 * @param {number} from
 * @param {number} to
 * @param {number} half
 */
function petal(cx, cy, angle, from, to, half) {
	const c = Math.cos(angle);
	const s = Math.sin(angle);
	/** @param {number} u @param {number} v */
	const p = (u, v) => `${r1(cx + u * c - v * s)} ${r1(cy + u * s + v * c)}`;
	const len = to - from;
	const a = from + len * 0.22;
	const b = to - len * 0.3;
	return (
		`M${p(from, 0)}C${p(a, half * 1.25)} ${p(b, half * 1.1)} ${p(to, 0)}` +
		`C${p(b, -half * 1.1)} ${p(a, -half * 1.25)} ${p(from, 0)}Z`
	);
}

/**
 * `count` petals evenly around a centre, the first along `offset`.
 * @param {number} cx
 * @param {number} cy
 * @param {number} count
 * @param {number} offset
 * @param {number} from
 * @param {number} to
 * @param {number} half
 */
function petals(cx, cy, count, offset, from, to, half) {
	return Array.from({ length: count }, (_, i) =>
		petal(cx, cy, offset + (2 * Math.PI * i) / count, from, to, half)
	).join('');
}

/**
 * Four-lobed quatrefoil: four arcs of radius `r` about lobe centres `d` from
 * the middle, meeting on the diagonals.
 * @param {number} cx
 * @param {number} cy
 * @param {number} d
 * @param {number} r
 */
function quatrefoil(cx, cy, d, r) {
	// Lobes at (±d, 0) and (0, ±d) meet on the diagonal at (s, s); with r < d
	// each lobe is more than a half circle, so the arcs take the long way.
	const s = (d + Math.sqrt(2 * r * r - d * d)) / 2;
	const large = s < d ? 1 : 0;
	/** @type {Array<[number, number]>} */
	const corners = [
		[s, -s],
		[s, s],
		[-s, s],
		[-s, -s]
	];
	let path = `M${r1(cx - s)} ${r1(cy - s)}`;
	for (const [u, v] of corners) path += `A${r} ${r} 0 ${large} 1 ${r1(cx + u)} ${r1(cy + v)}`;
	return `${path}Z`;
}

/**
 * Small diamonds at the given offsets from a centre.
 * @param {number} cx
 * @param {number} cy
 * @param {Array<[number, number]>} offsets
 * @param {number} rx
 * @param {number} ry
 */
function knots(cx, cy, offsets, rx, ry) {
	return offsets.map(([u, v]) => diamond(cx + u, cy + v, rx, ry)).join('');
}

/**
 * Braided cords and rosettes (Contact): threads that meet. Two three-strand
 * plaits run down the edges like the cords that finish an Armenian runner;
 * between them a column of embroidered tiles, an eight-petal rosette in a
 * ring alternating with a quatrefoil tile around a four-petal flower, tied to
 * the plaits and to each other by thin cords with knots. The plaits draw
 * themselves downward strand by strand, so they visibly weave, and each tile
 * turns into place as the plaits pass it.
 * @returns {import('./contract.js').Rail}
 */
export function braid() {
	const W = RAIL_WIDTH;
	const H = RAIL_HEIGHT;
	const cx = W / 2;
	/** @type {RailShape[]} */
	const shapes = [];

	// Plaits, mirrored in phase so the two cords fold in step. Indigo outer
	// strands, a cream strand between them; each run drawn as it is reached.
	/** @type {RailTone[]} */
	const tones = ['indigo', 'cream', 'indigo'];
	const plaits = [plait(PLAIT_X, 0), plait(W - PLAIT_X, Math.PI)];
	for (let k = 0; k < 3; k += 1) {
		for (const strands of plaits) {
			for (const run of strands[k]) {
				shapes.push({
					d: run.d,
					tone: tones[k],
					paint: 'stroke',
					width: STRAND,
					motion: 'draw',
					t: at(STRAND_T[k] + along(run.y0)),
					len: Math.max(0.05, at((1.3 * PACE * (run.y1 - run.y0)) / H))
				});
			}
		}
	}

	/** When the middle strand reaches `y`. @param {number} y */
	const passes = (y) => STRAND_T[1] + along(y);

	const tiles = H / PITCH;
	const edge = PLAIT_X + AMPLITUDE + STRAND / 2 + 2;
	/** Distance from the centre line to the knot halfway along each tie. */
	const knot = cx - (edge + cx - TILE - 1) / 2;
	const h = TILE - 2;
	for (let i = 0; i <= tiles; i += 1) {
		const cy = FIRST + i * PITCH;

		// Linking cord down the centre from the tile above to this one, with
		// a field bead halfway. The cord above the first tile comes from the
		// last tile of the tile above, and the one below the last tile is
		// the same cord again, so both sit on the seam.
		const from = cy - PITCH + TILE + 2;
		const to = cy - TILE - 2;
		const linked = passes(from);
		shapes.push(
			{
				d: line([
					[cx, from],
					[cx, to]
				]),
				tone: 'cream',
				paint: 'stroke',
				width: 2,
				motion: 'draw',
				t: at(linked),
				len: 0.08
			},
			{
				d: diamond(cx, (from + to) / 2, 5, 7),
				tone: 'field',
				paint: 'fill',
				motion: 'bloom',
				t: at(linked + 0.05),
				len: 0.1
			}
		);
		if (i === tiles) break;

		// Land as the plaits arrive, so start a little before them.
		const t = passes(cy) - 0.1;

		if (i % 2 === 0) {
			// (a) Eight-petal rosette in a ring, with a small centre ring.
			shapes.push(
				{
					d: circle(cx, cy, h),
					tone: 'cream',
					paint: 'stroke',
					width: 3,
					motion: 'turn',
					t: at(t),
					len: 0.2
				},
				{
					d: petals(cx, cy, 4, 0, 8 * S, 38 * S, 8 * S),
					tone: 'ink',
					paint: 'fill',
					motion: 'turn',
					t: at(t + 0.03),
					len: 0.2
				},
				{
					d: petals(cx, cy, 4, Math.PI / 4, 9 * S, 33 * S, 7 * S),
					tone: 'cream',
					paint: 'fill',
					motion: 'turn',
					t: at(t + 0.05),
					len: 0.2
				},
				{
					d: circle(cx, cy, 5),
					tone: 'field',
					paint: 'stroke',
					width: 3,
					motion: 'turn',
					t: at(t + 0.07),
					len: 0.16
				}
			);
		} else {
			// (b) Square tile: a quatrefoil of four lobed arcs around a
			// four-petal flower, with a field knot in each corner.
			const c = h - 9 * S;
			shapes.push(
				{
					d: `M${cx - h} ${cy - h}H${cx + h}V${cy + h}H${cx - h}Z`,
					tone: 'indigo',
					paint: 'stroke',
					width: 4,
					motion: 'turn',
					t: at(t),
					len: 0.2
				},
				{
					d: quatrefoil(cx, cy, 21 * S, r1(18 * S)),
					tone: 'ink',
					paint: 'stroke',
					width: 3,
					motion: 'turn',
					t: at(t + 0.03),
					len: 0.2
				},
				{
					d: petals(cx, cy, 4, Math.PI / 4, 7 * S, 21 * S, 5 * S),
					tone: 'ink',
					paint: 'fill',
					motion: 'turn',
					t: at(t + 0.04),
					len: 0.2
				},
				{
					d: petals(cx, cy, 4, 0, 6 * S, 30 * S, 8 * S),
					tone: 'cream',
					paint: 'fill',
					motion: 'turn',
					t: at(t + 0.05),
					len: 0.2
				},
				{
					d: knots(
						cx,
						cy,
						[
							[-c, -c],
							[c, -c],
							[c, c],
							[-c, c]
						],
						5,
						5
					),
					tone: 'field',
					paint: 'fill',
					motion: 'turn',
					t: at(t + 0.07),
					len: 0.16
				}
			);
		}

		// Threads that meet: a tie from each plait to the tile, drawn from the
		// plait inwards as it passes, knotted in gold halfway. One shape per
		// side, so each tie draws and each knot blooms on its own.
		for (const side of [-1, 1]) {
			shapes.push(
				{
					d: line([
						[cx + side * (cx - edge), cy],
						[cx + side * (TILE + 1), cy]
					]),
					tone: 'cream',
					paint: 'stroke',
					width: 2,
					motion: 'draw',
					t: at(t + 0.02),
					len: 0.1
				},
				{
					d: diamond(cx + side * knot, cy, 5, 7),
					tone: 'gold',
					paint: 'fill',
					motion: 'bloom',
					t: at(t + 0.08),
					len: 0.12
				}
			);
		}
	}

	return { name: 'braid', width: W, height: H, duration: 2.6, shapes };
}
