import { line } from './shapes.js';
import { RAIL_HEIGHT, RAIL_WIDTH } from './contract.js';

/** @typedef {[number, number]} Pt */
/** @typedef {{ pts: Pt[] }} StrapLine One strap centreline, top to bottom. */

const W = RAIL_WIDTH;
const H = RAIL_HEIGHT;

/** Three lines per strap: the offsets of its outer, centre and outer line. */
export const STRAP_OFFSETS = [-5, 0, 5];
const OUTER_WIDTH = 2.8;
const CENTRE_WIDTH = 1.8;
/** Half the over strap's band plus the clearance its under strap keeps. */
const CLEAR = 5 + OUTER_WIDTH / 2 + 3.6;

/** Six strands on six lanes, mirrored about the centre. */
const LANES = 6;
const LEFT = 24;
const PITCH = (W - 2 * LEFT) / (LANES - 1);
/**
 * One step: a 45° swap of neighbouring lanes, then a vertical dwell. The
 * pairs that swap alternate step by step, and so does which strap of every
 * crossing lies on top, so the plait repeats every two steps; that period
 * divides the tile, eight times.
 */
export const STRAP_STEP = 60;
export const STRAP_PERIOD = 2 * STRAP_STEP;
const DWELL = STRAP_STEP - PITCH;
/**
 * The tile edge sits in the middle of a dwell, where all six straps run
 * straight down: steps start half a dwell below every multiple of the step.
 */
const PHASE = DWELL / 2;
/** The lattice runs on beyond the tile so the over/under order is settled at its edges. */
const MARGIN = 2 * STRAP_PERIOD;

/**
 * The strap lattice: six strands plaited down the runner. Every step swaps
 * neighbouring lanes along 45° runs, the pairs 0–1, 2–3, 4–5 and 1–2, 3–4 by
 * turns, then dwells, so every crossing is a square X and each cell is an
 * octagon with four crossings at its points. Eyelets mark the cell centres
 * inside the tile, level with the crossings of the step beside them. The
 * lattice is periodic with `STRAP_PERIOD` and overruns the tile by `MARGIN`
 * at both ends; the rail clips it to the tile.
 * @returns {{ straps: StrapLine[], eyelets: Pt[] }}
 */
export function strapLattice() {
	const lane = Array.from({ length: LANES }, (_, i) => i);
	/** @param {number} l */
	const x = (l) => LEFT + l * PITCH;
	const start = PHASE - MARGIN;
	/** @type {Pt[][]} */
	const pts = lane.map((l) => [[x(l), start - DWELL]]);
	/** @type {Pt[]} */
	const eyelets = [];
	for (let step = 0; start + step * STRAP_STEP < H + MARGIN; step += 1) {
		const y = start + step * STRAP_STEP;
		const first = step % 2;
		lane.forEach((l, s) => pts[s].push([x(l), y]));
		lane.forEach((l, s) => {
			const k = l - first;
			if (k < 0) return;
			if (k % 2 === 0 && l + 1 < LANES) lane[s] = l + 1;
			else if (k % 2 === 1) lane[s] = l - 1;
		});
		// Level with these crossings, cells open between the pairs that cross.
		for (let l = 1 - first; l + 1 < LANES; l += 2) {
			const at = y + PITCH / 2;
			if (at > 0 && at < H) eyelets.push([x(l) + PITCH / 2, at]);
		}
		lane.forEach((l, s) => pts[s].push([x(l), y + PITCH]));
	}
	lane.forEach((l, s) => pts[s].push([x(l), H + MARGIN + DWELL]));
	return { straps: pts.map((p) => ({ pts: simplify(p) })), eyelets };
}

/**
 * Drops repeated and collinear points.
 * @param {Pt[]} pts
 */
function simplify(pts) {
	/** @type {Pt[]} */
	const out = [];
	for (const p of pts) {
		const last = out[out.length - 1];
		if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 1e-6) continue;
		if (out.length >= 2) {
			const a = out[out.length - 2];
			const cross = (last[0] - a[0]) * (p[1] - last[1]) - (last[1] - a[1]) * (p[0] - last[0]);
			if (Math.abs(cross) < 1e-6) out.pop();
		}
		out.push(p);
	}
	return out;
}

/**
 * A parallel copy of a polyline, with mitred corners.
 * @param {Pt[]} pts
 * @param {number} o
 * @returns {Pt[]}
 */
function offset(pts, o) {
	/** @param {Pt} a @param {Pt} b @returns {Pt} */
	const normal = (a, b) => {
		const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
		return [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
	};
	return pts.map((p, i) => {
		const n1 = i > 0 ? normal(pts[i - 1], p) : normal(p, pts[i + 1]);
		const n2 = i < pts.length - 1 ? normal(p, pts[i + 1]) : n1;
		const k = o / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
		return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
	});
}

/**
 * Cumulative arc length at every vertex.
 * @param {Pt[]} pts
 */
function arcs(pts) {
	const s = [0];
	for (let i = 1; i < pts.length; i += 1) {
		s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
	}
	return s;
}

/**
 * @typedef {object} Crossing
 * @property {Pt} p
 * @property {number} a strap index
 * @property {number} ia segment index on `a`
 * @property {number} sa arc length on `a`
 * @property {number} b
 * @property {number} ib
 * @property {number} sb
 * @property {number} over the strap on top, `a` or `b`
 */

/**
 * Every crossing of the lattice, with alternating over and under: walking
 * any strap, it passes over, under, over… like carved khachkar interlace.
 * @param {StrapLine[]} straps
 * @returns {Crossing[]}
 */
export function strapCrossings(straps) {
	/** @type {Crossing[]} */
	const found = [];
	const lengths = straps.map((strap) => arcs(strap.pts));
	straps.forEach((A, a) => {
		straps.forEach((B, b) => {
			if (b < a) return;
			for (let ia = 0; ia < A.pts.length - 1; ia += 1) {
				for (let ib = b === a ? ia + 2 : 0; ib < B.pts.length - 1; ib += 1) {
					const hit = intersect(A.pts[ia], A.pts[ia + 1], B.pts[ib], B.pts[ib + 1]);
					if (!hit) continue;
					const [u, v] = hit;
					const p = /** @type {Pt} */ ([
						A.pts[ia][0] + (A.pts[ia + 1][0] - A.pts[ia][0]) * u,
						A.pts[ia][1] + (A.pts[ia + 1][1] - A.pts[ia][1]) * u
					]);
					found.push({
						p,
						a,
						ia,
						sa: lengths[a][ia] + (lengths[a][ia + 1] - lengths[a][ia]) * u,
						b,
						ib,
						sb: lengths[b][ib] + (lengths[b][ib + 1] - lengths[b][ib]) * v,
						over: -1
					});
				}
			}
		});
	});

	// Alternate along each strap; a strap's phase follows from the first of
	// its crossings that a previous strap already decided.
	/** @type {Array<Array<{ c: Crossing, s: number, me: number }>>} */
	const events = straps.map(() => []);
	for (const c of found) {
		events[c.a].push({ c, s: c.sa, me: c.a });
		events[c.b].push({ c, s: c.sb, me: c.b });
	}
	events.forEach((list) => list.sort((x, y) => x.s - y.s));
	events.forEach((list) => {
		let phase = 0;
		const known = list.findIndex((e) => e.c.over !== -1);
		if (known !== -1) phase = (known + (list[known].c.over === list[known].me ? 0 : 1)) % 2;
		list.forEach((e, k) => {
			const mine = (k + phase) % 2 === 0;
			const other = e.c.a === e.me ? e.c.b : e.c.a;
			if (e.c.over === -1) e.c.over = mine ? e.me : other;
		});
	});
	return found;
}

/**
 * Parameters (u on ab, v on cd) where two segments cross, or null.
 * @param {Pt} a @param {Pt} b @param {Pt} c @param {Pt} d
 * @returns {[number, number] | null}
 */
function intersect(a, b, c, d) {
	const rx = b[0] - a[0];
	const ry = b[1] - a[1];
	const sx = d[0] - c[0];
	const sy = d[1] - c[1];
	const den = rx * sy - ry * sx;
	if (Math.abs(den) < 1e-9) return null;
	const u = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den;
	const v = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
	if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return null;
	return [u, v];
}

/**
 * Arc-length intervals of `pts` that lie inside the over strap's band
 * (within `CLEAR` of the line through `a` and `b`) close to crossing `p`.
 * @param {Pt[]} pts
 * @param {number[]} s
 * @param {Pt} a @param {Pt} b @param {Pt} p
 * @returns {Array<[number, number]>}
 */
function gaps(pts, s, a, b, p) {
	const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
	const n = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
	/** @param {Pt} q */
	const dist = (q) => n[0] * (q[0] - a[0]) + n[1] * (q[1] - a[1]);
	/** @type {Array<[number, number]>} */
	const out = [];
	for (let i = 0; i < pts.length - 1; i += 1) {
		const d0 = dist(pts[i]);
		const d1 = dist(pts[i + 1]);
		let lo = 0;
		let hi = 1;
		if (Math.abs(d1 - d0) < 1e-9) {
			if (Math.abs(d0) >= CLEAR) continue;
		} else {
			const u1 = (-CLEAR - d0) / (d1 - d0);
			const u2 = (CLEAR - d0) / (d1 - d0);
			lo = Math.max(0, Math.min(u1, u2));
			hi = Math.min(1, Math.max(u1, u2));
			if (lo >= hi) continue;
		}
		const mid = (lo + hi) / 2;
		const q = [
			pts[i][0] + (pts[i + 1][0] - pts[i][0]) * mid,
			pts[i][1] + (pts[i + 1][1] - pts[i][1]) * mid
		];
		if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 3 * CLEAR) continue;
		const ds = s[i + 1] - s[i];
		out.push([s[i] + lo * ds, s[i] + hi * ds]);
	}
	return out;
}

/**
 * The polyline between arc lengths `from` and `to`.
 * @param {Pt[]} pts @param {number[]} s @param {number} from @param {number} to
 * @returns {Pt[]}
 */
function slice(pts, s, from, to) {
	/** @param {number} at @returns {Pt} */
	const at = (at) => {
		let i = 0;
		while (i < s.length - 2 && s[i + 1] < at) i += 1;
		const u = (at - s[i]) / (s[i + 1] - s[i] || 1);
		return [
			pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u,
			pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u
		];
	};
	/** @type {Pt[]} */
	const out = [at(from)];
	for (let i = 0; i < pts.length; i += 1) if (s[i] > from && s[i] < to) out.push(pts[i]);
	out.push(at(to));
	return out;
}

/**
 * Splits a top-to-bottom polyline at the horizontal line `y`.
 * @param {Pt[]} pts @param {number} y
 * @returns {[Pt[], Pt[]]}
 */
function cutAt(pts, y) {
	/** @type {Pt[]} */
	const above = [];
	/** @type {Pt[]} */
	const below = [];
	for (let i = 0; i < pts.length; i += 1) {
		const p = pts[i];
		if (p[1] <= y) above.push(p);
		else {
			if (i > 0 && pts[i - 1][1] < y) {
				const q = pts[i - 1];
				const u = (y - q[1]) / (p[1] - q[1]);
				const m = /** @type {Pt} */ ([q[0] + (p[0] - q[0]) * u, y]);
				above.push(m);
				below.push(m);
			}
			below.push(p);
		}
	}
	return [above, below];
}

/**
 * Three-strand strap interlace (Projects): straps of three parallel lines,
 * plaited like the interlace carved into a khachkar, passing over and under
 * each other into octagonal cells, with gold eyelets in the knots, between
 * two cream frame lines. The tile repeats down the page: its edges cut the
 * straps mid-dwell, where they run straight, and its sixteen steps keep the
 * crossing order. Printed in from the top like a toolpath, one step at a
 * time: strap after strap, then that step's eyelets, as one even wave down
 * the tile, with the frame leading the way.
 * @returns {import('./contract.js').Rail}
 */
export function strap() {
	/** @type {import('./contract.js').RailShape[]} */
	const shapes = [];

	// Frame: a pair of cream rules down each side, all four at once like the
	// printer's skirt, a little ahead of the straps.
	for (const x of [4.5, 9.5, W - 9.5, W - 4.5]) {
		shapes.push({
			d: line([
				[x, 0],
				[x, H]
			]),
			tone: 'cream',
			paint: 'stroke',
			width: x === 4.5 || x === W - 4.5 ? 1.4 : 0.9,
			motion: 'draw',
			t: 0,
			len: 0.7
		});
	}

	const { straps, eyelets } = strapLattice();
	const crossings = strapCrossings(straps);

	// Every strap's three lines, broken where it passes under another, cut
	// into rows of one step each, from mid-dwell to mid-dwell, inside the
	// tile: per row the nozzle runs strap after strap, left to right.
	const ROW = STRAP_STEP;
	const ROWS = H / ROW;
	/** @type {Array<Array<{ k: number, o: number, d: string }>>} */
	const rows = Array.from({ length: ROWS }, () => []);
	straps.forEach((strapLine, k) => {
		STRAP_OFFSETS.forEach((o) => {
			const pts = offset(strapLine.pts, o);
			const s = arcs(pts);
			/** @type {Array<[number, number]>} */
			const cut = [];
			for (const c of crossings) {
				if (c.a !== k && c.b !== k) continue;
				if (c.over === k && c.a !== c.b) continue;
				const seg = c.over === c.a ? c.ia : c.ib;
				const over = straps[c.over].pts;
				cut.push(...gaps(pts, s, over[seg], over[seg + 1], c.p));
			}
			cut.sort((x, y) => x[0] - y[0]);
			/** @type {Pt[][]} */
			const pieces = [];
			let from = 0;
			for (const [lo, hi] of cut) {
				if (lo > from) pieces.push(slice(pts, s, from, lo));
				from = Math.max(from, hi);
			}
			if (from < s[s.length - 1]) pieces.push(slice(pts, s, from, s[s.length - 1]));

			rows.forEach((chunks, row) => {
				const top = row * ROW;
				/** @type {string[]} */
				const parts = [];
				for (const piece of pieces) {
					const inside = cutAt(cutAt(piece, top)[1], top + ROW)[0];
					if (inside.length >= 2) parts.push(line(inside));
				}
				if (parts.length) chunks.push({ k, o, d: parts.join('') });
			});
		});
	});

	// One even wave over the whole tile: each row starts a fixed beat after
	// the one above and finishes, eyelets included, inside the duration.
	const BEAT = 0.045;
	const STAGGER = 0.012;
	const LEN = 0.1;
	/** @param {number} row */
	const rowStart = (row) => 0.03 + row * BEAT;
	/** @param {number} value */
	const clamp = (value) => Math.round(Math.min(0.9, value) * 1000) / 1000;
	rows.forEach((chunks, row) => {
		// Straps in the order of their lanes at the top of the row.
		const top = row * ROW;
		const lanes = straps.map((strapLine) => cutAt(strapLine.pts, top)[1][0][0]);
		const order = [...new Set(chunks.map((c) => c.k))].sort((a, b) => lanes[a] - lanes[b]);
		for (const chunk of chunks) {
			shapes.push({
				d: chunk.d,
				tone: 'ink',
				paint: 'stroke',
				width: chunk.o === 0 ? CENTRE_WIDTH : OUTER_WIDTH,
				motion: 'draw',
				t: clamp(rowStart(row) + order.indexOf(chunk.k) * STAGGER),
				len: LEN
			});
		}
	});

	// Gold eyelets in the cells, a row at a time once its straps are down.
	/** @type {Map<number, Pt[]>} */
	const levels = new Map();
	for (const p of eyelets) levels.set(p[1], [...(levels.get(p[1]) ?? []), p]);
	for (const [y, dots] of levels) {
		const row = Math.floor(y / ROW);
		shapes.push({
			d: dots
				.map(([x]) =>
					line([
						[x, y],
						[x, y]
					])
				)
				.join(''),
			tone: 'gold',
			paint: 'stroke',
			width: 6,
			motion: 'fade',
			t: clamp(rowStart(row) + (LANES - 1) * STAGGER + LEN),
			len: 0.1
		});
	}

	return { name: 'strap', width: W, height: H, duration: 2.6, shapes };
}
