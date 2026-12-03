import { describe, expect, it } from 'vitest';
import {
	BAY,
	CAMERA,
	DEPTH,
	RIGHT_WING,
	VIEW,
	WING,
	WING_ROOT,
	buildTruss,
	project,
	rightWingPoint,
	truss
} from './truss.js';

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

	it('puts both solar blankets in the frame on the left, clear of the first label', () => {
		// The window's left edge, in units left of the tab grid (measured:
		// -13 at 1024px, -17 at 768px, -31 at 1280px, -40 at 1440px), and
		// the first tab's T0 mark (60 units in at 768px, 67 to 71 wider).
		const windowEdge = -12;
		const firstLabel = 58;
		const angle = (34 * Math.PI) / 180;
		const [inner, outer] = WING.blanket;
		/** @param {number} u @param {number} y */
		const at = (u, y) => project([WING.x + u * Math.cos(angle), y, 50 + u * Math.sin(angle)])[0];
		const root = -BAY - WING_ROOT.blanket;
		const left = [at(-outer, root), at(-inner, root)];
		const right = [at(inner, root), at(outer, root)];
		const lower = [at(-outer, 40), at(-inner - 2, 40)];
		expect(Math.min(...left)).toBeGreaterThan(windowEdge);
		// The two upper blankets either side of the mast, each a fair width.
		expect(Math.max(...left)).toBeLessThan(Math.min(...right));
		expect(Math.abs(left[1] - left[0])).toBeGreaterThan(35);
		expect(Math.abs(right[1] - right[0])).toBeGreaterThan(35);
		// The lower blanket and the mast stay left of the first label.
		expect(Math.max(...lower)).toBeLessThan(firstLabel);
		expect(at(0, 40)).toBeLessThan(firstLabel);
		expect(truss.layers.back.cell).not.toBe('');
	});

	it('starts the left upper blankets low, on top of a flat gimbal box', () => {
		// Low enough to stay on screen until the head lands, never inside
		// the gimbal box (the blankets' stowage boxes sit on its top).
		expect(WING_ROOT.blanket).toBeLessThanOrEqual(26);
		expect(WING_ROOT.blanket - 12).toBeGreaterThanOrEqual(WING_ROOT.gimbal);
	});

	it('turns the right wing the other way: one blanket in front of the truss, one behind', () => {
		const { near, far, half } = RIGHT_WING;
		/** @param {[number, number]} span */
		const corners = ([s0, s1]) => [s0, s1].flatMap((s) => [-half, half].map((t) => [s, t]));
		const nearCorners = corners([-near[0], -near[1]]).map(([s, t]) => rightWingPoint(s, t));
		const farCorners = corners(far).map(([s, t]) => rightWingPoint(s, t));
		// In depth: the near blanket toward the viewer, the far one past the back face.
		for (const [, , z] of nearCorners) expect(z).toBeLessThan(0);
		for (const [, , z] of farCorners) expect(z).toBeGreaterThan(DEPTH);
		// Long along the depth axis, not a mirror of the left wing's mast.
		expect(near[1] - near[0]).toBeGreaterThan(4 * half);
		expect(far[1] - far[0]).toBeGreaterThan(4 * half);
		expect(truss.layers.front.orange).not.toBe('');
		expect(truss.layers.front.cell).not.toBe('');
	});

	it('keeps the right wing in frame at desktop widths, above the bar and clear of the last label', () => {
		// The window's right edge, in units from the grid's left edge
		// (measured: 813 at 1024px, 817 at 768px, 1011 at 1440px, 1014 at
		// 1280px, 1201 at 1920px); the last label ends 722 units in, the
		// readout 898, and the bar (with the parked head) rises about 24
		// units above the track.
		const desktopEdge = 1011;
		const tabletEdge = 813;
		const lastLabel = 722;
		const barTop = -24;
		const { near, far, half } = RIGHT_WING;
		/** @param {number} s @param {number} t */
		const screen = (s, t) => project(rightWingPoint(s, t));
		const nearRoot = [screen(-near[0], -half), screen(-near[0], half)];
		const nearEnd = [screen(-near[1], -half), screen(-near[1], half)];
		const farRoot = [screen(far[0], -half), screen(far[0], half)];
		const farEnd = [screen(far[1], -half), screen(far[1], half)];
		// The near blanket starts right of the last label and inside the
		// frame, and reaches out of it to the right at 1280 to 1440px.
		for (const [x] of nearRoot) {
			expect(x).toBeGreaterThan(lastLabel + 50);
			expect(x).toBeLessThan(desktopEdge - 100);
		}
		for (const [x] of nearEnd) expect(x).toBeGreaterThan(desktopEdge);
		// It stays well above the bar, so it never crosses a label, the
		// rail or the head.
		for (let s = -near[0]; s >= -near[1]; s -= 20) {
			for (const t of [-half, half]) expect(screen(s, t)[1]).toBeLessThan(barTop - 30);
		}
		// The far blanket leans back over the last bays, high above the
		// bar, and is on screen from 768px up.
		for (const [x, y] of [...farRoot, ...farEnd]) {
			expect(x).toBeLessThan(tabletEdge);
			expect(y).toBeLessThan(-BAY - 60);
		}
		expect(Math.max(...farEnd.map(([x]) => x))).toBeLessThan(Math.min(...farRoot.map(([x]) => x)));
	});
});
