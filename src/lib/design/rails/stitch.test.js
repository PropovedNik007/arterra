import { describe, expect, it } from 'vitest';
import { RAIL_HEIGHT } from './contract.js';
import {
	STITCH_CELL,
	STITCH_CENTRES,
	STITCH_COLS,
	STITCH_MID,
	STITCH_PITCH,
	STITCH_ROWS,
	stitch,
	stitchCells,
	stitchFront,
	stitchWalk
} from './stitch.js';

const cells = stitchCells();
const rail = stitch();

/** @param {number} key */
const cellOf = (key) => [key % STITCH_COLS, Math.floor(key / STITCH_COLS)];

describe('stitch rail', () => {
	it('is mirror symmetric about the centre column', () => {
		for (const [key, tone] of cells) {
			const [col, row] = cellOf(key);
			expect(cells.get(row * STITCH_COLS + (2 * STITCH_MID - col))).toBe(tone);
		}
	});

	it('works mostly red, one white ring and a small gold heart per medallion', () => {
		const tones = [...cells.values()];
		expect(new Set(tones)).toEqual(new Set(['madder', 'cream', 'gold']));
		const count = (/** @type {string} */ tone) => tones.filter((t) => t === tone).length;
		expect(count('gold')).toBe(9 * STITCH_CENTRES.length);
		expect(count('madder') / tones.length).toBeGreaterThan(0.75);
		// One cream diamond ring of radius 6 (24 stitches) per medallion, nothing else.
		expect(count('cream')).toBe(24 * STITCH_CENTRES.length);
		for (const cy of STITCH_CENTRES) {
			for (let dy = -1; dy <= 1; dy += 1) {
				for (let dx = -1; dx <= 1; dx += 1) {
					expect(cells.get((cy + dy) * STITCH_COLS + STITCH_MID + dx)).toBe('gold');
				}
			}
		}
	});

	it('stitches every cell exactly once, each X as one unbroken subpath', () => {
		const subpaths = rail.shapes.flatMap((shape) => shape.d.split('M').slice(1));
		expect(subpaths).toHaveLength(cells.size);
		expect(new Set(subpaths).size).toBe(cells.size);
		for (const subpath of subpaths) {
			// Rising leg, back to the centre, falling leg: five points.
			expect(subpath.split('L')).toHaveLength(5);
		}
		const [col, row] = cellOf(cells.keys().next().value ?? 0);
		const walk = stitchWalk(col, row);
		expect(walk[2]).toEqual([(walk[0][0] + walk[1][0]) / 2, (walk[0][1] + walk[1][1]) / 2]);
		for (const [x, y] of walk) {
			expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true);
			expect(x - (240 - STITCH_COLS * STITCH_CELL) / 2 - col * STITCH_CELL).toBeGreaterThan(0);
			expect(y - row * STITCH_CELL).toBeLessThan(STITCH_CELL);
		}
	});

	it('leaves no isolated stitches scattered in the gutters', () => {
		for (const key of cells.keys()) {
			const [col, row] = cellOf(key);
			let neighbours = 0;
			for (let dy = -1; dy <= 1; dy += 1) {
				for (let dx = -1; dx <= 1; dx += 1) {
					const c = col + dx;
					const r = (row + dy + STITCH_ROWS) % STITCH_ROWS;
					if ((dx || dy) && c >= 0 && c < STITCH_COLS && cells.has(r * STITCH_COLS + c)) {
						neighbours += 1;
					}
				}
			}
			expect(neighbours).toBeGreaterThan(0);
		}
	});

	it('tiles seamlessly: one repeat at an exact pitch, across the seam too', () => {
		expect(STITCH_ROWS * STITCH_CELL).toBe(RAIL_HEIGHT);
		expect(STITCH_ROWS % STITCH_PITCH).toBe(0);
		// Medallion centres are pitch-spaced, including from the last back to the first.
		const gaps = STITCH_CENTRES.map(
			(cy, k) => (STITCH_CENTRES[k + 1] ?? STITCH_CENTRES[0] + STITCH_ROWS) - cy
		);
		expect(gaps).toEqual(STITCH_CENTRES.map(() => STITCH_PITCH));
		// The cloth is invariant under a shift by one pitch, wrapping at the seam.
		for (const [key, tone] of cells) {
			const [col, row] = cellOf(key);
			const shifted = ((row + STITCH_PITCH) % STITCH_ROWS) * STITCH_COLS + col;
			expect(cells.get(shifted)).toBe(tone);
		}
		// Nothing crosses the seam: every stitch stays inside its own cell, so
		// the rows meeting at y = 960 are spaced like any other two rows.
		const ys = rail.shapes.flatMap((shape) =>
			[...shape.d.matchAll(/[ML][\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]))
		);
		expect(ys.length).toBe(5 * cells.size);
		expect(Math.min(...ys)).toBeGreaterThan(0);
		expect(Math.max(...ys)).toBeLessThan(RAIL_HEIGHT);
	});

	it('runs the needle front down the whole tile from the top left', () => {
		for (const shape of rail.shapes) expect(shape.motion).toBe('draw');
		// Every stitch, not just the first of each shape, waits for the front.
		const starts = rail.shapes.flatMap((shape) =>
			shape.d
				.split('M')
				.slice(1)
				.map((subpath) => {
					const [x, y] = subpath.split('L')[0].split(' ').map(Number);
					const col = Math.floor((x - (240 - STITCH_COLS * STITCH_CELL) / 2) / STITCH_CELL);
					const row = Math.floor(y / STITCH_CELL);
					return { front: stitchFront(col, row), t: shape.t };
				})
		);
		for (const a of starts) {
			for (const b of starts) {
				if (a.front + 3 * STITCH_CELL < b.front) expect(a.t).toBeLessThanOrEqual(b.t);
			}
		}
		expect(rail.shapes[0].t).toBe(0);
		// One wave over the whole tile: the last stitches start late and
		// finish inside the duration, with no long pause between shapes.
		const ts = [...new Set(rail.shapes.map((shape) => shape.t))].sort((a, b) => a - b);
		expect(ts.at(-1)).toBeGreaterThan(0.7);
		for (const shape of rail.shapes) expect(shape.t + (shape.len ?? 0.3)).toBeLessThanOrEqual(1);
		for (let k = 1; k < ts.length; k += 1) expect(ts[k] - ts[k - 1]).toBeLessThanOrEqual(0.05);
		expect(rail.duration).toBeGreaterThanOrEqual(2.2);
		expect(rail.duration).toBeLessThanOrEqual(2.8);
	});

	it('opens the runner with a border band and repeats it between every medallion', () => {
		const band = (/** @type {number} */ top) =>
			[0, 1, 2].map((dy) =>
				Array.from({ length: STITCH_COLS }, (_, col) =>
					cells.get((top + dy) * STITCH_COLS + col)
				).join()
			);
		expect(band(0).join('')).toMatch(/madder/);
		for (let top = 0; top < STITCH_ROWS; top += STITCH_PITCH) expect(band(top)).toEqual(band(0));
		// Every column is stitched somewhere in the band.
		for (let col = 0; col < STITCH_COLS; col += 1) {
			expect([0, 1, 2].some((row) => cells.has(row * STITCH_COLS + col))).toBe(true);
		}
		const rows = [...cells.keys()].map((key) => cellOf(key)[1]);
		expect(Math.max(...rows)).toBeGreaterThanOrEqual(STITCH_ROWS - 8);
	});
});
