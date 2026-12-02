import { describe, expect, it } from 'vitest';
import { RAIL_HEIGHT, RAIL_WIDTH } from './contract.js';
import { braid } from './braid.js';

/**
 * End points of every command in an absolute path (control points included
 * for curves), enough to compare shapes.
 * @param {string} d
 */
function points(d) {
	const tokens = d.match(/[A-Za-z]|-?\d*\.?\d+/g) ?? [];
	/** @type {Array<[number, number]>} */
	const out = [];
	let command = '';
	let x = 0;
	let y = 0;
	let i = 0;
	const num = () => Number(tokens[i++]);
	while (i < tokens.length) {
		if (/[A-Za-z]/.test(tokens[i])) command = tokens[i++];
		if (command === 'Z') continue;
		if (command === 'H') x = num();
		else if (command === 'V') y = num();
		else if (command === 'A') {
			i += 5;
			[x, y] = [num(), num()];
		} else {
			const pairs = { C: 3, Q: 2, S: 2 }[command] ?? 1;
			for (let p = 0; p < pairs - 1; p += 1) out.push([num(), num()]);
			[x, y] = [num(), num()];
		}
		out.push([x, y]);
	}
	return out;
}

/**
 * Where a strand run (an `M` followed by cubic `C` segments) crosses height
 * `y`, if it does, found by walking each curve in small steps.
 * @param {string} d
 * @param {number} y
 */
function crossing(d, y) {
	const nums = (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
	let [x0, y0] = nums;
	for (let i = 2; i + 5 < nums.length; i += 6) {
		const [ax, ay, bx, by, x1, y1] = nums.slice(i, i + 6);
		/** @param {number} t @param {number} p0 @param {number} p1 @param {number} p2 @param {number} p3 */
		const at = (t, p0, p1, p2, p3) =>
			(1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t ** 2 * p2 + t ** 3 * p3;
		let prev = [x0, y0];
		for (let k = 1; k <= 32; k += 1) {
			const next = [at(k / 32, x0, ax, bx, x1), at(k / 32, y0, ay, by, y1)];
			if ((prev[1] - y) * (next[1] - y) <= 0 && prev[1] !== next[1]) {
				return prev[0] + ((y - prev[1]) / (next[1] - prev[1])) * (next[0] - prev[0]);
			}
			prev = next;
		}
		[x0, y0] = [x1, y1];
	}
	return null;
}

/** @param {import('./contract.js').RailShape} shape @param {boolean} mirror */
function key(shape, mirror) {
	const pts = [
		...new Set(
			points(shape.d).map(([x, y]) => `${Math.round(mirror ? RAIL_WIDTH - x : x)},${Math.round(y)}`)
		)
	].sort();
	return `${shape.tone}|${shape.motion}|${shape.t}|${pts.join(' ')}`;
}

describe('braid rail', () => {
	const rail = braid();
	const strands = rail.shapes.filter((shape) => shape.motion === 'draw' && shape.width === 7);

	it('is mirror symmetric about the centre line', () => {
		const shapes = rail.shapes.map((shape) => key(shape, false)).sort();
		const mirrored = rail.shapes.map((shape) => key(shape, true)).sort();
		expect(mirrored).toEqual(shapes);
	});

	it('breaks every strand where it passes under, one run per drawn shape', () => {
		// A stroke restarts its dash pattern on every subpath, so a drawn
		// shape with several subpaths would draw them all at once.
		for (const shape of rail.shapes.filter((s) => s.motion === 'draw')) {
			expect(shape.d.match(/M/g)).toHaveLength(1);
		}
		// Six strands, each broken twice per twist down the whole runner.
		expect(strands.length).toBeGreaterThan(6 * 16);
	});

	it('draws the plaits downward over the whole tile, in one wave', () => {
		// Strands start up to 0.08 apart, about 94 units of height.
		const runs = strands.map((shape) => ({ y: points(shape.d)[0][1], t: shape.t }));
		for (const a of runs) {
			for (const b of runs) {
				if (a.y + 100 < b.y && b.y < RAIL_HEIGHT - 20) expect(a.t).toBeLessThan(b.t);
			}
		}
	});
	it('tiles seamlessly: strands leave the bottom where they enter the top', () => {
		// The runner repeats the tile, so at every height just around the
		// seam the same strands (same tone, same place, same over/under,
		// since an under strand is broken there) must show at y and y + H.
		/** @param {number} y */
		const across = (y) =>
			strands
				.map((shape) => ({ tone: shape.tone, x: crossing(shape.d, y) }))
				.filter((hit) => hit.x !== null)
				.map((hit) => `${hit.tone}@${Math.round(Number(hit.x))}`)
				.sort();
		for (const y of [-6, -3, 0, 2, 4, 6]) {
			const top = across(y);
			expect(top.length).toBeGreaterThanOrEqual(4);
			expect(across(y + RAIL_HEIGHT)).toEqual(top);
		}
	});

	it('keeps the tile rhythm and ring/square alternation across the seam', () => {
		// Ring tiles are a cream ring, square tiles an indigo frame.
		const tiles = rail.shapes
			.filter((shape) => shape.motion === 'turn' && shape.paint === 'stroke')
			.filter((shape) => shape.width === 3 || shape.width === 4)
			.filter((shape) => shape.tone === 'cream' || shape.tone === 'indigo')
			.map((shape) => {
				const ys = points(shape.d).map(([, y]) => y);
				return { y: (Math.min(...ys) + Math.max(...ys)) / 2, kind: shape.tone };
			})
			.sort((a, b) => a.y - b.y);
		expect(tiles.length % 2).toBe(0);
		const pitch = tiles[1].y - tiles[0].y;
		expect(RAIL_HEIGHT % pitch).toBe(0);
		for (let i = 1; i < tiles.length; i += 1) {
			expect(tiles[i].y - tiles[i - 1].y).toBeCloseTo(pitch, 1);
			expect(tiles[i].kind).not.toBe(tiles[i - 1].kind);
		}
		// Across the seam: the next tile below the last is the first again.
		expect(tiles[0].y + RAIL_HEIGHT - tiles[tiles.length - 1].y).toBeCloseTo(pitch, 1);
		expect(tiles[0].kind).not.toBe(tiles[tiles.length - 1].kind);
	});

	it('runs the centre cord and its bead across the seam at both edges', () => {
		const cords = rail.shapes.filter((shape) => shape.tone === 'cream' && shape.width === 2);
		const vertical = cords
			.map((shape) => points(shape.d))
			.filter((pts) => pts.every(([x]) => x === RAIL_WIDTH / 2))
			.map((pts) => pts.map(([, y]) => y));
		const spans = (/** @type {number} */ y) =>
			vertical
				.filter((ys) => Math.min(...ys) < y && Math.max(...ys) > y)
				.map((ys) => ys.map((v) => v - y));
		expect(spans(0)).toHaveLength(1);
		expect(spans(RAIL_HEIGHT)).toEqual(spans(0));
	});
});
