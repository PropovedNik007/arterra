import { describe, expect, it } from 'vitest';
import { RAIL_HEIGHT, RAIL_WIDTH } from './contract.js';
import { steps } from './steps.js';

/**
 * Rectangles of a woven path (`M x0 y0 H x1 V y1 H x0 Z`, the only form the
 * generator emits), as [x0, y0, x1, y1].
 * @param {string} d
 */
function rects(d) {
	const out = [...d.matchAll(/M([\d.]+) ([\d.]+)H([\d.]+)V([\d.]+)H([\d.]+)Z/g)].map((m) =>
		m.slice(1, 5).map(Number)
	);
	expect(out.map((r) => `M${r[0]} ${r[1]}H${r[2]}V${r[3]}H${r[0]}Z`).join('')).toBe(d);
	return out;
}

/** Side of one square weave cell, in units. */
const CELL = 8;
const COLS = RAIL_WIDTH / CELL;
const ROWS = RAIL_HEIGHT / CELL;

/**
 * The tile as woven: the tone of every cell after painting all shapes in
 * order (later shapes win), indexed [row][col]. The half unit of downward
 * overlap that hides seams between passes is dropped.
 * @param {import('./contract.js').RailShape[]} shapes
 */
function raster(shapes) {
	/** @type {string[][]} */
	const grid = Array.from({ length: ROWS }, () => Array(COLS).fill(''));
	for (const shape of shapes) {
		for (const [x0, y0, x1, y1] of rects(shape.d)) {
			for (let r = y0 / CELL; r < Math.round(y1 / CELL); r += 1) {
				for (let c = x0 / CELL; c < x1 / CELL; c += 1) grid[r][c] = shape.tone;
			}
		}
	}
	return grid;
}

describe('steps rail', () => {
	const rail = steps();

	it('is built from stepped rectangles only, mirrored about the centre line', () => {
		/** @type {Map<string, number>} */
		const count = new Map();
		for (const shape of rail.shapes) {
			for (const [x0, y0, x1, y1] of rects(shape.d)) {
				const key = `${shape.tone} ${x0} ${y0} ${x1} ${y1}`;
				count.set(key, (count.get(key) ?? 0) + 1);
			}
		}
		for (const [key, n] of count) {
			const [tone, x0, y0, x1, y1] = key.split(' ');
			const mirror = `${tone} ${RAIL_WIDTH - Number(x1)} ${y0} ${RAIL_WIDTH - Number(x0)} ${y1}`;
			expect(count.get(mirror), key).toBe(n);
		}
	});

	it('weaves pass by pass, alternating the shuttle and moving downwards', () => {
		// The umber ground of each pass (umber teeth bloom later, as details).
		const passes = rail.shapes.filter(
			(shape) => shape.tone === 'umber' && shape.motion !== 'bloom'
		);
		expect(passes.length).toBeGreaterThan(40);
		passes.forEach((pass, i) => {
			expect(pass.motion).toBe(i % 2 ? 'sweep-right' : 'sweep-left');
			if (i) expect(pass.t).toBeGreaterThanOrEqual(passes[i - 1].t);
		});
		// Every coloured run travels with the umber pass it belongs to.
		for (const shape of rail.shapes) {
			if (!shape.motion.startsWith('sweep')) continue;
			const [, top] = rects(shape.d)[0];
			const pass = passes.findLast((p) => rects(p.d)[0][1] <= top);
			expect(pass?.motion).toBe(shape.motion);
			expect(pass?.t).toBe(shape.t);
		}
	});

	it('blooms each medallion detail only after the rows under it are woven', () => {
		const woven = rail.shapes.filter((shape) => shape.motion !== 'bloom');
		const details = rail.shapes.filter((shape) => shape.motion === 'bloom');
		expect(details.length).toBeGreaterThan(20);
		for (const detail of details) {
			const top = Math.min(...rects(detail.d).map((r) => r[1]));
			const under = woven.filter((shape) => rects(shape.d).some((r) => r[1] <= top && r[3] > top));
			expect(under.length).toBeGreaterThan(0);
			for (const shape of under) expect(detail.t).toBeGreaterThan(shape.t);
		}
	});

	it('tiles seamlessly: the weave repeats every two medallions, across the seam', () => {
		const grid = raster(rail.shapes);
		expect(grid.flat()).not.toContain('');
		// Two medallions (one of each colourway) are half the tile, so the
		// bottom half must equal the top half and row 119 runs on into row 0.
		const half = ROWS / 2;
		for (let r = 0; r < ROWS; r += 1) {
			expect(grid[(r + half) % ROWS].join(' '), `row ${r}`).toBe(grid[r].join(' '));
		}
	});

	it('spaces the central medallions evenly, including across the seam', () => {
		// The hearts mark the centres; each is two cells square.
		const hearts = rail.shapes
			.filter((shape) => shape.tone === 'cream')
			.flatMap((shape) => rects(shape.d))
			.filter(([x0, , x1]) => x0 + x1 === RAIL_WIDTH)
			.map(([, y0, , y1]) => (y0 + Math.round(y1 / CELL) * CELL) / 2)
			.sort((a, b) => a - b);
		expect(hearts.length % 2).toBe(0);
		const pitch = hearts[1] - hearts[0];
		expect(RAIL_HEIGHT % pitch).toBe(0);
		hearts.forEach((y, i) => {
			const next = i + 1 < hearts.length ? hearts[i + 1] : hearts[0] + RAIL_HEIGHT;
			expect(next - y).toBe(pitch);
		});
		// The colourways alternate, also from the last medallion to the first.
		const grid = raster(rail.shapes);
		const fields = hearts.map((y) => grid[y / CELL - 4][COLS / 2 - 4]);
		expect(new Set(fields).size).toBe(2);
		fields.forEach((tone, i) => expect(fields[(i + 1) % fields.length]).not.toBe(tone));
	});

	it('keeps cream to small marks and fits the whole entrance in its duration', () => {
		for (const shape of rail.shapes.filter((s) => s.tone === 'cream')) {
			for (const [x0, y0, x1, y1] of rects(shape.d)) {
				expect(x1 - x0).toBeLessThanOrEqual(2 * CELL);
				expect(Math.round(y1 / CELL) * CELL - y0).toBeLessThanOrEqual(2 * CELL);
			}
		}
		const end = Math.max(...rail.shapes.map((shape) => shape.t + (shape.len ?? 0.3)));
		expect(end).toBeLessThanOrEqual(1 + 1e-9);
		expect(rail.duration).toBeGreaterThanOrEqual(2.2);
		expect(rail.duration).toBeLessThanOrEqual(2.8);
	});
});
