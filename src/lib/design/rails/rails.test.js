import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RAIL_HEIGHT, RAIL_MOTIONS, RAIL_TONES, RAIL_WIDTH } from './contract.js';
import { RAIL_GENERATORS, getRail } from './index.js';
import { steppedDiamond, timeAt } from './shapes.js';

/**
 * Coordinates of an absolute-command path, as [x, y] pairs (H and V give the
 * other coordinate as NaN). Throws on relative or unsupported commands.
 * @param {string} d
 */
function points(d) {
	const tokens = d.match(/[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
	/** @type {Array<[number, number]>} */
	const out = [];
	let command = '';
	let i = 0;
	const num = () => Number(tokens[i++]);
	while (i < tokens.length) {
		if (/[A-Za-z]/.test(tokens[i])) command = tokens[i++];
		if (!/^[MLHVCQSTAZ]$/.test(command)) throw new Error(`unsupported command "${command}"`);
		if (command === 'Z') continue;
		if (command === 'H') out.push([num(), Number.NaN]);
		else if (command === 'V') out.push([Number.NaN, num()]);
		else if (command === 'A') {
			i += 5;
			out.push([num(), num()]);
		} else {
			const pairs = { M: 1, L: 1, T: 1, Q: 2, S: 2, C: 3 }[command] ?? 1;
			for (let p = 0; p < pairs; p += 1) out.push([num(), num()]);
		}
	}
	return out;
}

describe('rail helpers', () => {
	it('builds a symmetric stepped diamond', () => {
		const pts = points(steppedDiamond(100, 100, 3, 10));
		const xs = pts.map(([x]) => x);
		const ys = pts.map(([, y]) => y);
		expect(Math.min(...xs)).toBe(70);
		expect(Math.max(...xs)).toBe(130);
		expect(Math.min(...ys)).toBe(70);
		expect(Math.max(...ys)).toBe(130);
	});
	it('paces entrances over the visible top and caps late starts', () => {
		expect(timeAt(0)).toBe(0);
		expect(timeAt(430)).toBeCloseTo(0.4);
		expect(timeAt(5000)).toBe(0.85);
	});
});

describe.each(Object.keys(RAIL_GENERATORS))('rail "%s"', (name) => {
	const rail = getRail(/** @type {import('./index.js').RailName} */ (name));

	it('keeps the shared box, name and a sane duration', () => {
		expect(rail.name).toBe(name);
		expect(rail.width).toBe(RAIL_WIDTH);
		expect(rail.height).toBe(RAIL_HEIGHT);
		expect(rail.duration).toBeGreaterThanOrEqual(1.8);
		expect(rail.duration).toBeLessThanOrEqual(3.6);
	});

	it('is deterministic', () => {
		const fresh = RAIL_GENERATORS[/** @type {import('./index.js').RailName} */ (name)]();
		expect(JSON.stringify(fresh)).toBe(JSON.stringify(rail));
	});

	it('uses only known tones, paints and motions with valid timing', () => {
		expect(rail.shapes.length).toBeGreaterThan(0);
		expect(rail.shapes.length).toBeLessThanOrEqual(400);
		for (const shape of rail.shapes) {
			expect(RAIL_TONES).toContain(shape.tone);
			expect(RAIL_MOTIONS).toContain(shape.motion);
			expect(['fill', 'stroke']).toContain(shape.paint);
			expect(shape.t).toBeGreaterThanOrEqual(0);
			expect(shape.t).toBeLessThanOrEqual(0.9);
			if (shape.len !== undefined) {
				expect(shape.len).toBeGreaterThanOrEqual(0.05);
				expect(shape.len).toBeLessThanOrEqual(1);
			}
			if (shape.motion === 'draw') expect(shape.paint).toBe('stroke');
			if (shape.width !== undefined) expect(shape.paint).toBe('stroke');
		}
	});

	it('stays inside its box, fills it top to bottom and keeps a small footprint', () => {
		let minY = Infinity;
		let maxY = -Infinity;
		let size = 0;
		for (const shape of rail.shapes) {
			expect(shape.d).not.toMatch(/NaN|undefined|Infinity/);
			size += shape.d.length;
			for (const [x, y] of points(shape.d)) {
				if (!Number.isNaN(x)) {
					expect(x).toBeGreaterThanOrEqual(-2);
					expect(x).toBeLessThanOrEqual(RAIL_WIDTH + 2);
				}
				if (!Number.isNaN(y)) {
					expect(y).toBeGreaterThanOrEqual(-40);
					expect(y).toBeLessThanOrEqual(RAIL_HEIGHT + 40);
					minY = Math.min(minY, y);
					maxY = Math.max(maxY, y);
				}
			}
		}
		expect(minY).toBeLessThanOrEqual(40);
		expect(maxY).toBeGreaterThanOrEqual(RAIL_HEIGHT * 0.9);
		// Shipped as live SVG for the first tile and as a background image below.
		expect(size).toBeLessThanOrEqual(60_000);
	});

	it('starts its entrance at the top', () => {
		expect(Math.min(...rail.shapes.map((shape) => shape.t))).toBeLessThanOrEqual(0.1);
	});
});

describe('rail tokens', () => {
	const tokens = readFileSync(fileURLToPath(new URL('../tokens.css', import.meta.url)), 'utf8');
	it('keeps the rail half transparent, above the text-safe ornament ceiling only because no text overlaps it', () => {
		const opacity = Number(tokens.match(/--rail-opacity:\s*([\d.]+);/)?.[1]);
		expect(opacity).toBeGreaterThan(0.12);
		expect(opacity).toBeLessThanOrEqual(0.5);
	});
});
