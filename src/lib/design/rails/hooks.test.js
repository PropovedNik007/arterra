import { describe, expect, it } from 'vitest';
import { RAIL_HEIGHT, RAIL_WIDTH } from './contract.js';
import { HOOKS_ACCENTS, HOOKS_CHAIN_PITCH, HOOKS_PITCH, hooks } from './hooks.js';

/** All coordinate pairs of a path built from M/L/Z commands. @param {string} d */
function pairs(d) {
	return [...d.matchAll(/(-?\d*\.?\d+) (-?\d*\.?\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
}

/** Each subpath of a path as its own coordinate pairs. @param {string} d */
function subpaths(d) {
	return d
		.split('M')
		.filter(Boolean)
		.map((part) => pairs(`M${part}`));
}

/** Centre of the bounding box of some points. @param {number[][]} pts */
function centre(pts) {
	const xs = pts.map(([x]) => x);
	const ys = pts.map(([, y]) => y);
	return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

describe('hooks rail', () => {
	const rail = hooks();

	it('is mirror symmetric about the centre line, tone by tone', () => {
		/** @type {Map<string, Set<string>>} */
		const byTone = new Map();
		for (const shape of rail.shapes) {
			const set = byTone.get(shape.tone) ?? new Set();
			for (const [x, y] of pairs(shape.d)) set.add(`${x} ${y}`);
			byTone.set(shape.tone, set);
		}
		for (const [tone, set] of byTone) {
			for (const key of set) {
				const [x, y] = key.split(' ').map(Number);
				const mirror = `${Math.round((RAIL_WIDTH - x) * 10) / 10} ${y}`;
				expect(set.has(mirror), `${tone} ${key} has no mirror`).toBe(true);
			}
		}
	});

	it('opens every medallion from the heart outward: heart, ring, then hooks', () => {
		const rings = rail.shapes.filter((s) => s.tone === 'cream' && s.motion === 'bloom');
		const hearts = rail.shapes.filter((s) => s.tone === 'indigo' && s.paint === 'fill');
		const latches = rail.shapes.filter(
			(s) => s.tone === 'cream' && s.motion === 'draw' && (s.width ?? 2) >= 4
		);
		expect(rings.length).toBeGreaterThanOrEqual(3);
		const top = (/** @type {string} */ d) => Math.min(...pairs(d).map(([, y]) => y));
		const bottom = (/** @type {string} */ d) => Math.max(...pairs(d).map(([, y]) => y));
		for (const ring of rings) {
			const inside = (/** @type {string} */ d) =>
				top(d) >= top(ring.d) && bottom(d) <= bottom(ring.d);
			const heart = hearts.find((s) => inside(s.d));
			expect(heart, 'medallion has a heart').toBeDefined();
			expect(/** @type {{ t: number }} */ (heart).t).toBeLessThan(ring.t);
			const own = latches.filter(
				(s) => top(s.d) >= top(ring.d) - 40 && bottom(s.d) <= bottom(ring.d) + 40
			);
			// Four points, two curls each.
			expect(own).toHaveLength(8);
			for (const latch of own) expect(latch.t).toBeGreaterThan(ring.t);
		}
	});

	it('blooms every corner star in place, one star per shape', () => {
		const stars = rail.shapes.filter(
			(s) => s.paint === 'fill' && (s.d.match(/M/g) ?? []).length === 2 && pairs(s.d).length === 8
		);
		expect(stars.length).toBeGreaterThanOrEqual(12);
		for (const star of stars) expect(star.motion).toBe('bloom');
	});

	it('unrolls the ground before anything else and keeps hooks bold', () => {
		expect(rail.shapes[0]).toMatchObject({ tone: 'umber', motion: 'unroll', t: 0 });
		for (const shape of rail.shapes.slice(1)) expect(shape.t).toBeGreaterThan(0);
		for (const shape of rail.shapes.filter((s) => s.motion === 'draw' && s.tone !== 'cream')) {
			expect(shape.width ?? 2).toBeGreaterThanOrEqual(4);
		}
		for (const shape of rail.shapes.filter((s) => s.motion === 'draw' && s.tone === 'cream')) {
			// The guard lines are the only thin cream strokes.
			if ((shape.width ?? 2) < 4)
				expect(pairs(shape.d).every(([x]) => [6, 32, 208, 234].includes(x))).toBe(true);
		}
	});
});

describe('hooks rail repeats seamlessly down the page', () => {
	const rail = hooks();
	const H = RAIL_HEIGHT;
	const cx = RAIL_WIDTH / 2;
	const rings = rail.shapes.filter((s) => s.tone === 'cream' && s.motion === 'bloom');
	const ringYs = new Set(rings.map((s) => centre(pairs(s.d))[1]));
	// Every motif, medallion or cross, has one indigo heart on the centre line.
	const motifs = rail.shapes
		.filter((s) => s.tone === 'indigo' && s.paint === 'fill')
		.map((s) => centre(pairs(s.d))[1])
		.sort((a, b) => a - b)
		.map((y) => ({ y, kind: ringYs.has(y) ? 'medallion' : 'cross' }));

	it('spaces the motifs at one pitch, across the seam too', () => {
		expect(H % HOOKS_PITCH).toBe(0);
		expect(motifs).toHaveLength(H / HOOKS_PITCH);
		for (let i = 1; i < motifs.length; i += 1) {
			expect(motifs[i].y - motifs[i - 1].y).toBe(HOOKS_PITCH);
		}
		expect(motifs[0].y + H - motifs[motifs.length - 1].y).toBe(HOOKS_PITCH);
	});

	it('alternates medallion and cross in an even count, so the next tile carries on', () => {
		expect(motifs.length % 2).toBe(0);
		expect(motifs.filter((m) => m.kind === 'medallion')).toHaveLength(motifs.length / 2);
		motifs.forEach((m, i) => expect(m.kind).not.toBe(motifs[(i + 1) % motifs.length].kind));
	});

	it('cycles the accent tones motif by motif without a break at the seam', () => {
		const accents = motifs.map(({ y }) => {
			const tones = new Set(
				rail.shapes
					.filter(
						(s) =>
							s.paint === 'fill' &&
							/** @type {readonly string[]} */ (HOOKS_ACCENTS).includes(s.tone) &&
							Math.abs(centre(pairs(s.d))[0] - cx) > 20 &&
							Math.abs(centre(pairs(s.d))[1] - y) < HOOKS_PITCH / 2
					)
					.map((s) => s.tone)
			);
			expect(tones.size, `motif at ${y} has one accent`).toBe(1);
			return [...tones][0];
		});
		const n = accents.length;
		expect(n % HOOKS_ACCENTS.length).toBe(0);
		accents.forEach((tone, i) => {
			expect(tone).not.toBe(accents[(i + 1) % n]);
			expect(tone).toBe(accents[(i + HOOKS_ACCENTS.length) % n]);
		});
	});

	it('runs the border chains at one pitch with cream and madder alternating across the seam', () => {
		for (const band of [19, RAIL_WIDTH - 19]) {
			const chain = rail.shapes
				.filter((s) => (s.tone === 'cream' || s.tone === 'madder') && s.paint === 'fill')
				.flatMap((s) =>
					subpaths(s.d)
						.filter((pts) => {
							const xs = pts.map(([x]) => x);
							return Math.min(...xs) === band - 8 && Math.max(...xs) === band + 8;
						})
						.map((pts) => ({ y: centre(pts)[1], tone: s.tone }))
				)
				.sort((a, b) => a.y - b.y);
			expect(chain.length % 2).toBe(0);
			expect(chain).toHaveLength(H / HOOKS_CHAIN_PITCH);
			for (let i = 1; i < chain.length; i += 1) {
				expect(chain[i].y - chain[i - 1].y).toBe(HOOKS_CHAIN_PITCH);
			}
			expect(chain[0].y + H - chain[chain.length - 1].y).toBe(HOOKS_CHAIN_PITCH);
			chain.forEach((link, i) => expect(link.tone).not.toBe(chain[(i + 1) % chain.length].tone));
		}
	});

	it('runs the ground and guard lines edge to edge at the same x top and bottom', () => {
		const ground = pairs(rail.shapes[0].d);
		expect(Math.min(...ground.map(([, y]) => y))).toBe(0);
		expect(Math.max(...ground.map(([, y]) => y))).toBe(H);
		const guards = rail.shapes.filter(
			(s) => s.tone === 'cream' && s.paint === 'stroke' && (s.width ?? 2) < 4
		);
		const lines = guards.flatMap((s) => subpaths(s.d));
		expect(lines).toHaveLength(4);
		for (const pts of lines) {
			const atTop = pts.filter(([, y]) => y === 0).map(([x]) => x);
			const atBottom = pts.filter(([, y]) => y === H).map(([x]) => x);
			expect(atTop).toHaveLength(1);
			expect(atBottom).toEqual(atTop);
		}
	});

	it('repeats whatever crosses one edge at the other, so no tile is cut off', () => {
		/** @param {import('./contract.js').RailShape} s @param {number} dy */
		const key = (s, dy) =>
			`${s.tone} ${s.paint} ${s.width ?? ''} ${subpaths(s.d)
				.map((pts) => pts.map(([x, y]) => `${x},${Math.round((y + dy) * 10) / 10}`).join(';'))
				.join('|')}`;
		const all = new Set(rail.shapes.map((s) => key(s, 0)));
		let crossing = 0;
		for (const shape of rail.shapes) {
			const ys = pairs(shape.d).map(([, y]) => y);
			if (Math.min(...ys) < 0) {
				crossing += 1;
				expect(all.has(key(shape, H)), `${shape.tone} at the top is repeated at the bottom`).toBe(
					true
				);
			}
			if (Math.max(...ys) > H) {
				crossing += 1;
				expect(all.has(key(shape, -H)), `${shape.tone} at the bottom is repeated at the top`).toBe(
					true
				);
			}
		}
		// The first medallion's top hooks reach over the top edge.
		expect(crossing).toBeGreaterThan(0);
	});

	it('weaves the first tile in as one wave over its whole height', () => {
		expect(rail.duration).toBeGreaterThanOrEqual(2.2);
		expect(rail.duration).toBeLessThanOrEqual(2.8);
		const hearts = rail.shapes
			.filter((s) => s.tone === 'indigo' && s.paint === 'fill')
			.sort((a, b) => centre(pairs(a.d))[1] - centre(pairs(b.d))[1]);
		const starts = hearts.map((s) => s.t);
		for (let i = 1; i < starts.length; i += 1) {
			const step = starts[i] - starts[i - 1];
			expect(step).toBeGreaterThan(0);
			expect(Math.abs(step - (starts[1] - starts[0]))).toBeLessThan(0.015);
		}
		for (const shape of rail.shapes) expect(shape.t + (shape.len ?? 0.3)).toBeLessThanOrEqual(1);
	});
});
