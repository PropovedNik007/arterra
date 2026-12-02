import { describe, expect, it } from 'vitest';
import {
	BEAM_FADE_MS,
	LAYERS,
	TRAVEL_MS,
	beamFrames,
	ghostFrames,
	lean,
	nextTabIndex,
	parseDuration,
	printMotion,
	printPath,
	readout,
	scanFrames,
	seededRandom,
	sparkFrames,
	sparkSpray,
	tickFrames,
	travelDuration
} from './printHead.js';

/** @param {Keyframe} frame */
function point(frame) {
	const match = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(String(frame.transform));
	if (!match) throw new Error(`no translate in ${frame.transform}`);
	return { x: Number(match[1]), y: Number(match[2]) };
}

/** @param {Keyframe[]} keyframes */
function offsets(keyframes) {
	return keyframes.map((frame) => Number(frame.offset));
}

const move = { dx: -300, width: 80, layer: 100, layerHeight: 2.4, hop: 7 };

describe('travelDuration', () => {
	it('lasts 350-550ms, longer for longer moves', () => {
		expect(travelDuration(0)).toBe(TRAVEL_MS.min);
		expect(travelDuration(10_000)).toBe(TRAVEL_MS.max);
		expect(travelDuration(-600)).toBe(564);
		expect(travelDuration(300)).toBeLessThan(travelDuration(800));
		expect(TRAVEL_MS).toMatchObject({ min: 420, max: 580 });
	});
});

describe('parseDuration', () => {
	it('reads milliseconds, seconds and bare numbers', () => {
		expect(parseDuration('120ms')).toBe(120);
		expect(parseDuration(' 0.12s ')).toBe(120);
		expect(parseDuration('80')).toBe(80);
		expect(parseDuration('')).toBe(0);
		expect(parseDuration('auto')).toBe(0);
	});
});

describe('printPath', () => {
	it('starts at the old head and ends at rest', () => {
		const { keyframes } = printPath(move);
		expect(point(keyframes[0])).toEqual({ x: -300, y: 0 });
		expect(point(keyframes.at(-1) ?? {})).toEqual({ x: 0, y: 0 });
		expect(keyframes[0].offset).toBe(0);
		expect(keyframes.at(-1)?.offset).toBe(1);
	});

	it('keeps offsets in order and lasts travel plus every layer', () => {
		const { keyframes, duration, travel } = printPath(move);
		expect(duration).toBe(travel + LAYERS * move.layer);
		const list = offsets(keyframes);
		expect(list).toEqual([...list].sort((a, b) => a - b));
	});

	it('hops, overshoots the underline start and settles back onto it', () => {
		const { pose, travel } = printMotion(move);
		const start = -move.width;
		// Moving right (from -300 to -80): the overshoot goes past -80.
		const xs = Array.from({ length: 101 }, (_, index) => pose((travel * index) / 100).x);
		expect(Math.max(...xs)).toBeGreaterThan(start + 2);
		expect(pose(travel - 0.01).x).toBeCloseTo(start, 1);
		// The hop lifts it above both its start and its landing height.
		const ys = Array.from({ length: 101 }, (_, index) => pose((travel * index) / 100).y);
		expect(Math.min(...ys)).toBeLessThan(-move.hop / 2);
	});

	it('flexes a little under acceleration, then level', () => {
		const flex = printMotion(move);
		const angles = Array.from({ length: 101 }, (_, index) =>
			Math.abs(flex.pose((flex.travel * index) / 100).r)
		);
		expect(Math.max(...angles)).toBeLessThanOrEqual(2);
		const right = printMotion(move);
		expect(right.pose(right.travel * 0.2).r).toBeGreaterThan(0);
		expect(right.pose(right.travel * 0.6).r).toBeLessThan(0);
		expect(right.pose(right.travel).r).toBe(0);
		const left = printMotion({ ...move, dx: 300 });
		expect(left.pose(left.travel * 0.2).r).toBeLessThan(0);
	});

	it('prints each layer one step higher, snaking', () => {
		const { pose, travel } = printMotion(move);
		const passes = Array.from({ length: LAYERS }, (_, index) => {
			const begin = travel + index * move.layer;
			return [pose(begin + 0.01), pose(begin + move.layer - 0.01)];
		});
		expect(passes.map(([from]) => +from.y.toFixed(2))).toEqual([4.8, 2.4, 0]);
		expect(passes.map(([from, to]) => Math.sign(to.x - from.x))).toEqual([1, -1, 1]);
		for (const [from, to] of passes) expect(from.y).toBe(to.y);
	});
});

describe('ghostFrames', () => {
	it('follows the travel faintly and is gone at both ends', () => {
		const { pose, travel } = printMotion(move);
		const frames = ghostFrames(pose, travel, 0.4);
		expect(frames[0].opacity).toBe(0);
		expect(frames.at(-1)?.opacity).toBe(0);
		expect(Math.max(...frames.map((frame) => Number(frame.opacity)))).toBeLessThanOrEqual(0.4);
		expect(point(frames[0])).toEqual({ x: -300, y: 0 });
	});
});

describe('tickFrames', () => {
	it('lights a window of rail ticks that trails the head', () => {
		const { pose, travel, direction } = printMotion(move);
		const frames = tickFrames({ pose, travel, tail: 180, restX: 600, width: 1200, direction });
		expect(frames[0].opacity).toBe(0);
		expect(frames.at(-1)?.opacity).toBe(0);
		expect(frames.at(-1)?.offset).toBe(1);
		const lefts = frames.map((frame) =>
			Number(/px (-?[\d.]+)px\)$/.exec(String(frame.clipPath))?.[1])
		);
		// Moving right: the window's left edge moves right with the head.
		expect(lefts.at(-2)).toBeGreaterThan(lefts[0]);
	});
});

describe('sparks', () => {
	it('fly up, then fall under gravity, fading out', () => {
		const frames = sparkFrames({ x: 0, y: 0, vx: 50, vy: -300, gravity: 1400, life: 500 });
		const ys = frames.map((frame) => point(frame).y);
		const top = Math.min(...ys);
		expect(top).toBeLessThan(-20);
		expect(ys.indexOf(top)).toBeGreaterThan(0);
		expect(ys.at(-1)).toBeGreaterThan(top);
		expect(frames[0].opacity).toBe(1);
		expect(frames.at(-1)?.opacity).toBe(0);
	});

	it('are reproducible from a seed and all end in time', () => {
		const { pose, travel } = printMotion(move);
		const spray = (/** @type {number} */ seed) =>
			sparkSpray({
				count: 20,
				pose,
				travel,
				layer: 100,
				end: travel + 540,
				random: seededRandom(seed)
			});
		expect(spray(7)).toEqual(spray(7));
		const sparks = spray(7);
		expect(sparks).toHaveLength(20);
		for (const spark of sparks) {
			expect(spark.delay).toBeGreaterThanOrEqual(travel);
			expect(spark.delay + spark.duration).toBeLessThanOrEqual(travel + 540 + 1);
		}
	});
});

describe('beamFrames and scanFrames', () => {
	const { pose, travel } = printMotion(move);
	const beam = beamFrames({
		pose,
		travel,
		panel: 480,
		tipX: 500,
		width: 1200,
		band: 700,
		barGap: 6
	});

	it('runs from the nozzle down to a scan plane rising to the bar', () => {
		expect(beam.duration).toBe(480 + BEAM_FADE_MS);
		expect(beam.plane[0].opacity).toBe(0);
		expect(beam.plane.at(-1)?.opacity).toBe(0);
		expect(String(beam.plane[1].clipPath)).toMatch(/^polygon\(/);
		// The first apex is the nozzle at the underline's start, at the bottom layer.
		expect(String(beam.plane[0].clipPath)).toContain('420px 4.8px');
		expect(String(beam.plane[0].clipPath)).toContain('706px');
		expect(String(beam.plane.at(-2)?.clipPath)).toContain('1200px 6px');
		const list = offsets(beam.plane);
		expect(list).toEqual([...list].sort((a, b) => a - b));
	});

	it('waits as a dim plate during travel, then rises with the beam', () => {
		const scan = scanFrames({ travel, panel: 480, band: 700, spot: beam.spot, width: 1200 });
		expect(scan.duration).toBe(travel + 480 + BEAM_FADE_MS);
		expect(scan.line[1].opacity).toBeLessThan(1);
		expect(scan.line[1].transform).toBe('translateY(700px)');
		expect(scan.line.at(-2)?.transform).toBe('translateY(0px)');
		expect(scan.line.at(-1)?.opacity).toBe(0);
		const list = offsets(scan.line);
		expect(list).toEqual([...list].sort((a, b) => a - b));
	});
});

describe('lean', () => {
	it('eases a capped way along the track toward the target', () => {
		expect(lean(200)).toEqual({ x: '16px', y: '0px', rotate: '1.5deg' });
		expect(lean(-50)).toEqual({ x: '-10px', y: '0px', rotate: '-1.5deg' });
		expect(lean(-900)).toEqual({ x: '-16px', y: '0px', rotate: '-1.5deg' });
		expect(lean(0)).toEqual({ x: '0px', y: '0px', rotate: '0deg' });
		expect(lean(100, { lift: 3 }).y).toBe('-3px');
	});
});

describe('nextTabIndex', () => {
	it('wraps arrows and jumps with Home and End', () => {
		expect(nextTabIndex({ key: 'ArrowRight' }, 3, 4)).toBe(0);
		expect(nextTabIndex({ key: 'ArrowRight' }, 1, 4)).toBe(2);
		expect(nextTabIndex({ key: 'ArrowLeft' }, 0, 4)).toBe(3);
		expect(nextTabIndex({ key: 'Home' }, 2, 4)).toBe(0);
		expect(nextTabIndex({ key: 'End' }, 0, 4)).toBe(3);
	});

	it('ignores other keys and browser shortcuts', () => {
		expect(nextTabIndex({ key: 'Enter' }, 1, 4)).toBeNull();
		expect(nextTabIndex({ key: 'ArrowDown' }, 1, 4)).toBeNull();
		expect(nextTabIndex({ key: 'ArrowLeft', altKey: true }, 1, 4)).toBeNull();
		expect(nextTabIndex({ key: 'ArrowRight', metaKey: true }, 1, 4)).toBeNull();
		expect(nextTabIndex({ key: 'Home', ctrlKey: true }, 1, 4)).toBeNull();
		expect(nextTabIndex({ key: 'End' }, 0, 0)).toBeNull();
	});
});

describe('readout', () => {
	it('names the move and the tool', () => {
		expect(readout('parked', 0)).toBe('T0 · parked');
		expect(readout('travel', 2)).toBe('G0 X2 · travel');
		expect(readout('print', 3)).toBe('G1 X3 E3 · print');
	});
});
