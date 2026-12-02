import { describe, expect, it } from 'vitest';
import { BAY, CAMERA, DEPTH, VIEW, buildTruss, project, truss } from './truss.js';

/** Every number in a path's data. @param {string} d */
function numbers(d) {
	return (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
}

describe('project', () => {
	it('keeps the front face where it is, so it stays on the track', () => {
		expect(project([120, -100, 0])).toEqual([120, -100]);
		expect(project([-600, 0, 0])).toEqual([-600, 0]);
	});

	it('draws deeper points smaller, toward the camera centre (above the truss)', () => {
		const [x, y] = project([0, 0, DEPTH]);
		expect(x).toBeGreaterThan(0);
		expect(x).toBeLessThan(CAMERA.x);
		// The camera looks from above: the far bottom chord sits higher on screen.
		expect(y).toBeLessThan(0);
		expect(y).toBeGreaterThan(-BAY);
	});
});

describe('buildTruss', () => {
	it('is deterministic (server and client render the same drawing)', () => {
		expect(buildTruss()).toEqual(truss);
	});

	it('puts a truss node at every tab edge and centre (two bays per tab)', () => {
		for (const x of [0, 100, 200, 300, 400, 500, 600, 700, 800]) {
			expect(truss.nodes).toContain(x);
		}
		expect(BAY * 8).toBe(800);
	});

	it('draws every ink in every depth it needs, and only finite numbers', () => {
		const { front, mid, back } = truss.layers;
		expect(front.per).not.toBe('');
		expect(front.inf).not.toBe('');
		expect(front.seams).not.toBe('');
		expect(mid.per).not.toBe('');
		expect(mid.trav).not.toBe('');
		expect(back.orange).not.toBe('');
		expect(back.soft).not.toBe('');
		for (const layer of Object.values(truss.layers)) {
			for (const d of Object.values(layer)) {
				for (const value of numbers(d)) expect(Number.isFinite(value)).toBe(true);
			}
		}
	});

	it('keeps the front face above the track, clear of the labels hung below it', () => {
		const ys = numbers(truss.layers.front.per).filter((_, index) => index % 2 === 1);
		expect(Math.max(...ys)).toBeLessThanOrEqual(3);
		expect(Math.min(...ys)).toBeGreaterThanOrEqual(-BAY - 3);
	});

	it('stays light enough to inline in the page', () => {
		const size = Object.values(truss.layers)
			.flatMap((layer) => Object.values(layer))
			.join('').length;
		expect(size).toBeLessThan(45_000);
	});

	it('spans the view the component lays out (track 640 of 840 units down)', () => {
		expect(VIEW).toEqual({ x: -600, y: -640, width: 2000, height: 840 });
		expect(-VIEW.y / VIEW.height).toBeCloseTo(0.7619, 4);
	});
});
