import { describe, expect, it } from 'vitest';
import heroToolpath from '#lib/design/ornaments/hero.json';
import {
	EARLY_RELEASE,
	GRAVITY_ATTACK,
	HOLD_SECONDS,
	RING_UNITS,
	armOutline,
	bangPower,
	dragOffset,
	easeOutCubic,
	holdGravity,
	letterPull,
	parsePolylines,
	signFrame,
	springStep
} from './helpers.js';
import { nameLines } from './letters.js';

describe('nameLines', () => {
	it('puts each word on its own line with name-wide letter indices', () => {
		const lines = nameLines('  Artur   Sogomonyan ');
		expect(lines.map((line) => line.map((l) => l.char).join(''))).toEqual(['Artur', 'Sogomonyan']);
		expect(lines[0][0]).toEqual({ char: 'A', index: 0 });
		expect(lines[1][0]).toEqual({ char: 'S', index: 5 });
		expect(lines.flat().map((l) => l.index)).toEqual([...Array(15).keys()]);
	});

	it('keeps non-Latin letters whole', () => {
		expect(nameLines('Արթուր').flat()).toHaveLength(6);
	});
});

describe('bangPower', () => {
	it('eases back without a bang on an early release', () => {
		expect(bangPower(0)).toBeNull();
		expect(bangPower(EARLY_RELEASE - 0.01)).toBeNull();
		expect(bangPower(Number.NaN)).toBeNull();
	});

	it('grows with the hold and never exceeds 1', () => {
		const half = /** @type {number} */ (bangPower(0.5));
		expect(bangPower(EARLY_RELEASE)).toBeCloseTo(0.35 + EARLY_RELEASE * 0.65);
		expect(half).toBeGreaterThan(/** @type {number} */ (bangPower(EARLY_RELEASE)));
		expect(bangPower(1)).toBe(1);
		expect(bangPower(3)).toBe(1);
	});
});

describe('easeOutCubic', () => {
	it('runs 0 to 1, fast first, and clamps', () => {
		expect(easeOutCubic(0)).toBe(0);
		expect(easeOutCubic(1)).toBe(1);
		expect(easeOutCubic(0.5)).toBeCloseTo(0.875);
		expect(easeOutCubic(-1)).toBe(0);
		expect(easeOutCubic(2)).toBe(1);
	});
});

describe('holdGravity', () => {
	it('is at rest without a hold and full at the full charge', () => {
		expect(holdGravity(0)).toBe(0);
		expect(holdGravity(Number.NaN)).toBe(0);
		expect(holdGravity(1)).toBeCloseTo(1);
		expect(holdGravity(5)).toBeLessThanOrEqual(1);
	});

	it('grips within the first 100 ms, not only at the end', () => {
		const at100ms = holdGravity(0.1 / HOLD_SECONDS);
		expect(holdGravity(GRAVITY_ATTACK)).toBeGreaterThan(0.3);
		expect(at100ms).toBeGreaterThan(0.3);
		// The old power2.in collapse was below 0.01 there.
		expect(at100ms).toBeGreaterThan(50 * (0.1 / HOLD_SECONDS) ** 2);
	});

	it('keeps building over the whole hold', () => {
		let last = -1;
		for (let i = 0; i <= 40; i++) {
			const g = holdGravity(i / 40);
			expect(g).toBeGreaterThan(last);
			last = g;
		}
		expect(holdGravity(0.5)).toBeLessThan(holdGravity(0.9));
	});
});

describe('letterPull', () => {
	it('leaves the letters home at rest and pulls every letter in at the full charge', () => {
		for (let order = 0; order < 15; order++) {
			expect(letterPull(0, order, 15)).toBe(0);
			expect(letterPull(1, order, 15)).toBeCloseTo(1);
		}
	});

	it('moves every letter a little at once', () => {
		const early = 0.1 / HOLD_SECONDS;
		for (let order = 0; order < 15; order++) {
			expect(letterPull(early, order, 15)).toBeGreaterThan(0.03);
			expect(letterPull(early, order, 15)).toBeLessThan(0.1);
		}
	});

	it('pulls the leading letter deeper than the last one mid-hold', () => {
		expect(letterPull(0.6, 0, 15)).toBeGreaterThan(letterPull(0.6, 14, 15));
		expect(letterPull(0.6, 0, 1)).toBeGreaterThan(0);
	});
});

describe('springStep', () => {
	it('settles exactly on the target', () => {
		const s = { x: 0, v: 0 };
		for (let i = 0; i < 300; i++) springStep(s, 10, 1 / 60, 7, 0.72);
		expect(s).toEqual({ x: 10, v: 0 });
	});

	it('overshoots a little when underdamped (the spring-back)', () => {
		const s = { x: 1, v: 0 };
		let lowest = 1;
		for (let i = 0; i < 120; i++) lowest = Math.min(lowest, springStep(s, 0, 1 / 60, 20, 0.5).x);
		expect(lowest).toBeLessThan(0);
		expect(lowest).toBeGreaterThan(-0.3);
	});

	it('stays stable over a long frame and ignores negative time', () => {
		const s = { x: 0, v: 0 };
		springStep(s, 1, 1, 20, 0.5);
		expect(Number.isFinite(s.x)).toBe(true);
		expect(Math.abs(s.x)).toBeLessThan(2);
		const before = { ...s };
		springStep(s, 1, -1, 20, 0.5);
		expect(s).toEqual(before);
	});
});

describe('dragOffset', () => {
	it("follows the pointer from the sign's rest", () => {
		expect(dragOffset(500, 1000, 1440, 100)).toBe(-500);
		expect(dragOffset(1000, 1000, 1440, 100)).toBe(0);
	});

	it('keeps the sign inside the hero by the margin', () => {
		expect(dragOffset(-50, 1000, 1440, 100)).toBe(100 - 1000);
		expect(dragOffset(2000, 1000, 1440, 100)).toBe(1340 - 1000);
	});

	it('never inverts on a hero smaller than two margins', () => {
		expect(dragOffset(0, 50, 100, 80)).toBe(0);
		expect(dragOffset(100, 50, 100, 80)).toBe(0);
	});
});

describe('signFrame', () => {
	const fov = 40;
	const radius = 1.35;

	it('puts the ring at the ornament box radius and its centre on the box', () => {
		const box = { x: 432, y: 433, size: 836 };
		const frame = signFrame({ width: 1440, height: 866, box, fov, radius });
		// Projected ring radius in px at that distance equals the ornament's ring.
		const pxPerUnit = 866 / (2 * frame.distance * Math.tan((fov * Math.PI) / 360));
		expect(radius * pxPerUnit).toBeCloseTo(box.size * (RING_UNITS / 1000), 6);
		expect(frame.shiftX).toBe(432 - 720);
		expect(frame.shiftY).toBe(0);
		expect(frame.ndcX).toBeCloseTo(432 / 720 - 1);
		expect(frame.ndcY).toBeCloseTo(0);
	});

	it('handles a sign below the fold (mobile: half of it showing)', () => {
		const frame = signFrame({
			width: 375,
			height: 700,
			box: { x: 187.5, y: 684, size: 375 },
			fov,
			radius
		});
		expect(frame.shiftX).toBe(0);
		expect(frame.shiftY).toBe(334);
		expect(frame.ndcY).toBeLessThan(-0.9);
		expect(Number.isFinite(frame.distance)).toBe(true);
	});
});

describe('parsePolylines', () => {
	it('reads absolute and relative moves, lines, and closes', () => {
		expect(parsePolylines('M0 0L10 0l0 10H0V5z m2 2h3v3')).toEqual([
			[
				[0, 0],
				[10, 0],
				[10, 10],
				[0, 10],
				[0, 5]
			],
			[
				[2, 2],
				[5, 2],
				[5, 5]
			]
		]);
	});

	it('treats numbers after a move as implicit line-tos', () => {
		expect(parsePolylines('m1 1 2 0 0 2')).toEqual([
			[
				[1, 1],
				[3, 1],
				[3, 3]
			]
		]);
	});
});

describe('armOutline on the hero toolpath', () => {
	const arms = heroToolpath.perimeters.slice(1).map(armOutline);

	it('finds eight arms around the centre', () => {
		expect(arms).toHaveLength(8);
		for (const arm of arms) {
			expect(arm.points.length).toBeGreaterThan(2);
			expect(arm.radius).toBeGreaterThan(50);
			expect(arm.radius).toBeLessThan(RING_UNITS);
		}
	});

	it('spaces the arms evenly around the ring', () => {
		const angles = arms.map((arm) => arm.angle).sort((a, b) => a - b);
		const gaps = angles.map((a, i) => (angles[(i + 1) % 8] - a + Math.PI * 2) % (Math.PI * 2));
		for (const gap of gaps) expect(gap).toBeCloseTo(Math.PI / 4, 1);
	});
});
