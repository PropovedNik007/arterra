import { describe, expect, it } from 'vitest';
import { RAIL_HEIGHT, RAIL_WIDTH } from './contract.js';
import { STRAP_PERIOD, STRAP_STEP, strap, strapCrossings, strapLattice } from './strap.js';

const H = RAIL_HEIGHT;
const { straps, eyelets } = strapLattice();
const crossings = strapCrossings(straps);
/** Rows of one step, as the rail times them. */
const ROW = STRAP_STEP;

/**
 * Distance from `p` to the segment `ab`.
 * @param {[number, number]} p @param {[number, number]} a @param {[number, number]} b
 */
function toSegment(p, a, b) {
	const dx = b[0] - a[0];
	const dy = b[1] - a[1];
	const u = Math.max(
		0,
		Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy))
	);
	return Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dy);
}

/**
 * Start and end points of every subpath of an `M…L…` path.
 * @param {string} d
 */
function ends(d) {
	return d
		.split('M')
		.filter(Boolean)
		.flatMap((sub) => {
			const nums = sub.split(/[L ]/).filter(Boolean).map(Number);
			return [
				[nums[0], nums[1]],
				[nums[nums.length - 2], nums[nums.length - 1]]
			];
		});
}

describe('strap interlace', () => {
	it('mirrors the strap centrelines about the middle of the runner', () => {
		const key = (/** @type {Array<[number, number]>} */ pts) =>
			pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
		const lines = new Set(straps.map((s) => key(s.pts)));
		for (const s of straps) {
			expect(lines.has(key(s.pts.map(([x, y]) => [RAIL_WIDTH - x, y])))).toBe(true);
		}
	});

	it('weaves strictly over, under, over along every strap', () => {
		expect(crossings.length).toBeGreaterThan(30);
		straps.forEach((_, k) => {
			const along = crossings
				.filter((c) => c.a === k || c.b === k)
				.sort((x, y) => (x.a === k ? x.sa : x.sb) - (y.a === k ? y.sa : y.sb))
				.map((c) => c.over === k);
			along.forEach((over, i) => {
				if (i > 0) expect(over).toBe(!along[i - 1]);
			});
		});
		for (const c of crossings) expect([c.a, c.b]).toContain(c.over);
	});

	it('crosses only mid-run, well clear of every bend', () => {
		for (const c of crossings) {
			for (const k of [c.a, c.b]) {
				for (const p of straps[k].pts.slice(1, -1)) {
					expect(Math.hypot(p[0] - c.p[0], p[1] - c.p[1])).toBeGreaterThanOrEqual(12);
				}
			}
		}
	});

	it('breaks all three lines of the under strap at each crossing', () => {
		const ink = strap()
			.shapes.filter((s) => s.tone === 'ink')
			.flatMap((s) => ends(s.d));
		for (const c of crossings) {
			if (c.p[1] < 0 || c.p[1] > 960) continue;
			const near = ink.filter(([x, y]) => Math.hypot(x - c.p[0], y - c.p[1]) < 18);
			expect(near.length).toBe(6);
		}
	});

	it('sets every eyelet in an open cell, clear of the straps', () => {
		expect(eyelets.length).toBeGreaterThan(20);
		for (const e of eyelets) {
			for (const s of straps) {
				for (let i = 0; i < s.pts.length - 1; i += 1) {
					expect(toSegment(e, s.pts[i], s.pts[i + 1])).toBeGreaterThan(16);
				}
			}
		}
	});

	it('prints the frame first, the straps row by row and the eyelets last per row', () => {
		const rail = strap();
		const frame = rail.shapes.filter((s) => s.tone === 'cream');
		const ink = rail.shapes.filter((s) => s.tone === 'ink');
		const gold = rail.shapes.filter((s) => s.tone === 'gold');
		expect(frame.every((s) => s.motion === 'draw' && s.t === 0)).toBe(true);
		expect(ink.every((s) => s.motion === 'draw' && s.paint === 'stroke')).toBe(true);
		expect(gold.every((s) => s.motion === 'fade')).toBe(true);
		expect(Math.min(...ink.map((s) => s.t))).toBeGreaterThan(0);
		expect(Math.min(...gold.map((s) => s.t))).toBeGreaterThan(Math.min(...ink.map((s) => s.t)));
	});
	it('keeps each row in step: three lines together, six straps, eyelets after', () => {
		const rail = strap();
		const ink = rail.shapes.filter((s) => s.tone === 'ink');
		const gold = rail.shapes.filter((s) => s.tone === 'gold');
		/** @param {string} d */
		const topY = (d) => Number(d.slice(1).split(/[L ]/)[1]);
		/** @type {Map<number, typeof ink>} */
		const rows = new Map();
		for (const s of ink) {
			const row = Math.floor((topY(s.d) + 1) / ROW);
			rows.set(row, [...(rows.get(row) ?? []), s]);
		}
		expect(rows.size).toBe(H / ROW);
		for (const [row, chunks] of rows) {
			const starts = [...new Set(chunks.map((s) => s.t))];
			expect(starts).toHaveLength(6);
			for (const t of starts) expect(chunks.filter((s) => s.t === t)).toHaveLength(3);
			const top = row * ROW;
			const done = Math.max(...chunks.map((s) => s.t + (s.len ?? 0.3)));
			const dots = gold.filter((g) => {
				const y = topY(g.d);
				return y >= top && y < top + ROW;
			});
			expect(dots).toHaveLength(1);
			for (const g of dots) expect(g.t).toBeGreaterThanOrEqual(done - 1e-9);
			for (const g of dots) expect(g.t + (g.len ?? 0.3)).toBeLessThanOrEqual(1);
		}
	});

	it('weaves in as one even wave over the whole tile', () => {
		const rail = strap();
		expect(rail.duration).toBeGreaterThanOrEqual(2.2);
		expect(rail.duration).toBeLessThanOrEqual(2.8);
		/** @param {string} d */
		const topY = (d) => Number(d.slice(1).split(/[L ]/)[1]);
		const firsts = new Map();
		for (const s of rail.shapes.filter((s) => s.tone === 'ink')) {
			const row = Math.floor((topY(s.d) + 1) / ROW);
			firsts.set(row, Math.min(firsts.get(row) ?? 1, s.t));
		}
		const beats = [...firsts.keys()]
			.sort((a, b) => a - b)
			.map((row, i, all) => (i ? firsts.get(row) - firsts.get(all[i - 1]) : 0))
			.slice(1);
		for (const beat of beats) expect(beat).toBeCloseTo(beats[0], 6);
		// No row waits more than a fifth of a second for the one above.
		expect(beats[0] * rail.duration).toBeLessThan(0.2);
	});
});

describe('strap tile seam', () => {
	it('repeats the plait a whole number of times down the tile', () => {
		expect(H % STRAP_PERIOD).toBe(0);
		expect(STRAP_PERIOD % STRAP_STEP).toBe(0);
	});

	it('spaces the eyelet levels a step apart, across the seam too, alternating 2 and 3', () => {
		const levels = [...new Set(eyelets.map(([, y]) => y))].sort((a, b) => a - b);
		const xs = levels.map((y) =>
			eyelets
				.filter((e) => e[1] === y)
				.map(([x]) => x.toFixed(2))
				.sort()
				.join()
		);
		expect(levels.length % 2).toBe(0);
		levels.forEach((y, i) => {
			if (i) expect(y - levels[i - 1]).toBeCloseTo(STRAP_STEP, 6);
		});
		expect(levels[0] + H - levels[levels.length - 1]).toBeCloseTo(STRAP_STEP, 6);
		xs.forEach((set, i) => {
			expect(xs[(i + 2) % xs.length]).toBe(set);
			expect(xs[(i + 1) % xs.length]).not.toBe(set);
		});
	});

	it('lines up every strap line at the top and bottom edge', () => {
		const ink = strap().shapes.filter((s) => s.tone === 'ink');
		/** @param {number} edge */
		const at = (edge) =>
			ink
				.flatMap((s) => ends(s.d))
				.filter(([, y]) => Math.abs(y - edge) < 1e-6)
				.map(([x]) => x)
				.sort((a, b) => a - b);
		const top = at(0);
		expect(top).toHaveLength(6 * 3);
		expect(at(H)).toEqual(top);
		// The centrelines run straight down through the seam, on the same lanes.
		/** @param {Array<[number, number]>} pts @param {number} y */
		const xAt = (pts, y) => {
			const i = pts.findIndex((p, j) => j > 0 && p[1] >= y);
			const [a, b] = [pts[i - 1], pts[i]];
			expect(b[0]).toBeCloseTo(a[0], 6);
			return a[0];
		};
		/** @param {number} y */
		const lanes = (y) => straps.map((s) => xAt(s.pts, y).toFixed(3)).sort();
		expect(lanes(H)).toEqual(lanes(0));
		expect(new Set(lanes(0)).size).toBe(6);
	});

	it('keeps the over/under order of every crossing one tile further on', () => {
		/** @param {import('./strap.js').Crossing} c */
		const overGoesRight = (c) => {
			const pts = straps[c.over].pts;
			const seg = c.over === c.a ? c.ia : c.ib;
			return pts[seg + 1][0] > pts[seg][0];
		};
		/** @param {number} x @param {number} y */
		const find = (x, y) =>
			crossings.find((c) => Math.abs(c.p[0] - x) < 1e-6 && Math.abs(c.p[1] - y) < 1e-6);
		let seam = 0;
		for (const c of crossings) {
			if (c.p[1] < 0 || c.p[1] > H) continue;
			for (const shift of [STRAP_PERIOD, H, -H]) {
				const twin = find(c.p[0], c.p[1] + shift);
				if (!twin) continue;
				if (shift !== STRAP_PERIOD) seam += 1;
				expect(overGoesRight(twin)).toBe(overGoesRight(c));
			}
		}
		expect(seam).toBeGreaterThan(4);
	});
});
