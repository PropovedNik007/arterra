import { describe, expect, it } from 'vitest';
import { GLIDE_KEYS, GLIDE_TIME, glideAction, glideDuration, glideEase } from './glide.js';

/**
 * Speed (share of the distance per share of the time) around `t`.
 * @param {number} t
 * @param {number} [h]
 */
function speed(t, h = 1e-3) {
	return (glideEase(Math.min(1, t + h)) - glideEase(Math.max(0, t - h))) / (2 * h);
}

describe('glideEase', () => {
	it('starts at 0, ends at 1, and stays there outside the glide', () => {
		expect(glideEase(0)).toBe(0);
		expect(glideEase(1)).toBe(1);
		expect(glideEase(-0.5)).toBe(0);
		expect(glideEase(1.5)).toBe(1);
		expect(glideEase(Number.NaN)).toBe(0);
	});

	it('passes through every key', () => {
		for (const [t, p] of GLIDE_KEYS) expect(glideEase(t)).toBeCloseTo(p, 10);
	});

	it('never goes backwards or past the target', () => {
		let last = 0;
		for (let i = 1; i <= 2000; i += 1) {
			const p = glideEase(i / 2000);
			expect(p).toBeGreaterThanOrEqual(last - 1e-12);
			expect(p).toBeLessThanOrEqual(1);
			last = p;
		}
	});

	it('eases in and out, at its fastest early, slower through the arrival', () => {
		expect(speed(0.002)).toBeLessThan(0.1);
		expect(speed(0.998)).toBeLessThan(0.1);
		let peak = 0;
		let peakAt = 0;
		for (let i = 1; i < 1000; i += 1) {
			const v = speed(i / 1000);
			if (v > peak) {
				peak = v;
				peakAt = i / 1000;
			}
		}
		expect(peakAt).toBeGreaterThan(0.1);
		expect(peakAt).toBeLessThan(0.35);
		// Through the station's arrival (the middle of the distance) it runs
		// under its top speed, and the last fifth of the distance takes
		// about a third of the time.
		expect(speed(0.5)).toBeLessThan(peak);
		const at = (/** @type {number} */ share) => {
			let t = 0;
			while (glideEase(t) < share) t += 1e-3;
			return t;
		};
		expect(1 - at(0.8)).toBeGreaterThan(0.28);
	});
});

describe('glideDuration', () => {
	it('grows with the distance, within its bounds', () => {
		expect(glideDuration(0)).toBe(GLIDE_TIME.min);
		expect(glideDuration(1000)).toBeLessThan(glideDuration(1500));
		expect(glideDuration(100_000)).toBe(GLIDE_TIME.max);
		expect(glideDuration(-1500)).toBe(glideDuration(1500));
	});

	it('takes about three seconds over a desktop hero (1440 × 900)', () => {
		const ms = glideDuration(1729);
		expect(ms).toBeGreaterThanOrEqual(2600);
		expect(ms).toBeLessThanOrEqual(3200);
	});

	it('takes about as long over a phone hero (375 × 812, measured 1208 px)', () => {
		const ms = glideDuration(1208);
		expect(ms).toBeGreaterThanOrEqual(2600);
		expect(ms).toBeLessThanOrEqual(3200);
	});
});

describe('glideAction', () => {
	it('keeps to the plan while nothing else moves the page', () => {
		expect(glideAction({ drift: 0, moved: false, movedBefore: false })).toBe('carry');
		// Rounding of fractional offsets is not a move.
		expect(glideAction({ drift: 0.5, moved: false, movedBefore: false })).toBe('carry');
	});

	it('re-plans when the hold comes or goes under it', () => {
		// The target moves (the glide's frame reads the new layout first)...
		expect(glideAction({ drift: 0, moved: true, movedBefore: false })).toBe('replan');
		// ...and the page's own correction lands after the glide's write,
		// so the next frame finds the page 900 px on (741 to 1641) under a
		// still target: carry on from there, never back to 896.
		expect(glideAction({ drift: 900, moved: false, movedBefore: true })).toBe('replan');
		expect(glideAction({ drift: -900, moved: true, movedBefore: false })).toBe('replan');
	});

	it('hands the page back when the reader scrolls it under a still target', () => {
		expect(glideAction({ drift: 60, moved: false, movedBefore: false })).toBe('yield');
		expect(glideAction({ drift: -60, moved: false, movedBefore: false })).toBe('yield');
	});
});
