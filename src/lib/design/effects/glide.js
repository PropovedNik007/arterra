/**
 * A slow, script-driven scroll for the home page's scroll cue: long enough
 * to watch the hero's hold go by (the stars rain, the sign leaves, the
 * station flies in, the extruder arrives), where the browser's own smooth
 * scroll would skip it in a blink.
 *
 * The motion runs on the window's scroll position, one write per frame,
 * aimed at a target read afresh every frame (the page can change height
 * under it: the hold comes and goes with the scene). The first wheel,
 * touch, press or scroll key hands the page straight back to the reader.
 * The easing and the duration are pure, and tested.
 */

/**
 * The glide's shape, as (time, distance) keys: a gentle start, its top speed
 * early (through the hold, where the scene is scrubbed and smoothed anyway),
 * a little under that while the station flies in and the tabs come up, and
 * a long settle as the head arrives and the bar sticks.
 * @type {ReadonlyArray<readonly [number, number]>}
 */
export const GLIDE_KEYS = [
	[0, 0],
	[0.3, 0.36],
	[0.68, 0.8],
	[1, 1]
];

/**
 * Tangents for a monotone cubic Hermite through the keys (Fritsch–Carlson),
 * at rest at both ends.
 * @param {ReadonlyArray<readonly [number, number]>} keys
 */
function tangents(keys) {
	const slopes = keys.slice(1).map(([x, y], index) => (y - keys[index][1]) / (x - keys[index][0]));
	const out = keys.map((_, index) => {
		if (index === 0 || index === keys.length - 1) return 0;
		const before = slopes[index - 1];
		const after = slopes[index];
		return before * after <= 0 ? 0 : (before + after) / 2;
	});
	// Keep each segment monotone.
	slopes.forEach((slope, index) => {
		if (slope === 0) {
			out[index] = 0;
			out[index + 1] = 0;
			return;
		}
		const a = out[index] / slope;
		const b = out[index + 1] / slope;
		const length = Math.hypot(a, b);
		if (length > 3) {
			out[index] = (3 * a * slope) / length;
			out[index + 1] = (3 * b * slope) / length;
		}
	});
	return out;
}

const TANGENTS = tangents(GLIDE_KEYS);

/**
 * Share of the distance covered at share `t` of the time: 0 at 0, 1 at 1,
 * never backwards.
 * @param {number} t
 */
export function glideEase(t) {
	if (!(t > 0)) return 0;
	if (t >= 1) return 1;
	let index = 0;
	while (t > GLIDE_KEYS[index + 1][0]) index += 1;
	const [x0, y0] = GLIDE_KEYS[index];
	const [x1, y1] = GLIDE_KEYS[index + 1];
	const h = x1 - x0;
	const s = (t - x0) / h;
	const s2 = s * s;
	const s3 = s2 * s;
	return (
		(2 * s3 - 3 * s2 + 1) * y0 +
		(s3 - 2 * s2 + s) * h * TANGENTS[index] +
		(-2 * s3 + 3 * s2) * y1 +
		(s3 - s2) * h * TANGENTS[index + 1]
	);
}

/** The glide's length: a base plus a little per px, within bounds (ms). */
export const GLIDE_TIME = { base: 1500, perPx: 0.95, min: 1600, max: 3200 };

/** How far (px) the page may sit off the glide's last write before it counts. */
export const GLIDE_DRIFT = 2;

/**
 * What a frame of the glide does, from what changed since the last one:
 * `drift`, how far the page sits off the glide's last write (px); `moved`,
 * whether the target moved this frame; `movedBefore`, whether it moved the
 * frame before. The page's own corrections (the hold coming or going, and
 * the page keeping its content in place, which lands a frame after the
 * target moves) always come with a moved target: carry on from wherever
 * the page now is ('replan'). A page that moved under a still target was
 * moved by the reader (the scrollbar, find in page): hand it back
 * ('yield'). Otherwise keep to the plan ('carry').
 * @param {{ drift: number, moved: boolean, movedBefore: boolean }} change
 * @returns {'carry' | 'replan' | 'yield'}
 */
export function glideAction({ drift, moved, movedBefore }) {
	const drifted = Math.abs(drift) > GLIDE_DRIFT;
	if (moved) return 'replan';
	if (!drifted) return 'carry';
	return movedBefore ? 'replan' : 'yield';
}

/**
 * How long a glide over `distance` px takes, ms.
 * @param {number} distance
 */
export function glideDuration(distance) {
	const { base, perPx, min, max } = GLIDE_TIME;
	return Math.round(Math.min(max, Math.max(min, base + perPx * Math.abs(distance))));
}

/** Keys that scroll the page: any of them ends a glide. */
const SCROLL_KEYS = new Set([
	'ArrowUp',
	'ArrowDown',
	'ArrowLeft',
	'ArrowRight',
	'PageUp',
	'PageDown',
	'Home',
	'End',
	' ',
	'Spacebar',
	'Tab',
	'Escape'
]);

/**
 * Glide the window to `target()` (a scroll offset, read every frame), then
 * call `onEnd(true)`; the reader's own input (wheel, touch, a press, a
 * scroll key, or a scroll of their own under it, as from the scrollbar)
 * stops it where it is with `onEnd(false)`. Returns a function
 * that stops it too (no `onEnd`). Each write is instant: the page's CSS
 * `scroll-behavior: smooth` is lifted while it runs, so the browser never
 * eases a frame of its own on top.
 * @param {() => number} target
 * @param {{ duration?: number, ease?: (t: number) => number, onEnd?: (arrived: boolean) => void }} [options]
 */
export function glideTo(target, { duration, ease = glideEase, onEnd } = {}) {
	const root = document.documentElement;
	const startY = window.scrollY;
	const distance = target() - startY;
	const length = duration ?? glideDuration(distance);
	const behavior = root.style.scrollBehavior;
	const events = /** @type {const} */ (['wheel', 'touchstart', 'pointerdown']);
	let frame = 0;
	let done = false;
	let start = 0;
	let span = distance;
	let lastEnd = clampScroll(startY + distance);
	let lastShare = 0;
	let lastWritten = startY;
	let movedBefore = false;

	/** @param {boolean | null} arrived null: stopped by the page, no callback */
	const finish = (arrived) => {
		if (done) return;
		done = true;
		cancelAnimationFrame(frame);
		for (const type of events) window.removeEventListener(type, interrupt, true);
		window.removeEventListener('keydown', onKey, true);
		root.style.scrollBehavior = behavior;
		if (arrived !== null) onEnd?.(arrived);
	};
	const interrupt = () => finish(false);
	/** @param {KeyboardEvent} event */
	const onKey = (event) => {
		if (SCROLL_KEYS.has(event.key)) finish(false);
	};

	/** @param {number} now */
	const step = (now) => {
		if (done) return;
		if (!start) start = now;
		const t = Math.min(1, (now - start) / length);
		const end = clampScroll(target());
		const moved = Math.abs(end - lastEnd) > 1;
		const action = glideAction({ drift: window.scrollY - lastWritten, moved, movedBefore });
		movedBefore = moved;
		if (action === 'yield') {
			finish(false);
			return;
		}
		// The page changed height under the glide (the hold came or went),
		// moved the target and kept its content in place: carry on from
		// wherever the page now is, with the same share of the way still to
		// go, so it neither jumps back nor stalls against the top.
		if (action === 'replan' && lastShare < 1) {
			span = (end - window.scrollY) / (1 - lastShare);
		}
		// The distance still to go shrinks with the easing, measured back
		// from the live target.
		const share = ease(t);
		const y = t >= 1 ? end : end - (1 - share) * span;
		lastEnd = end;
		lastShare = share;
		window.scrollTo({ top: y, behavior: 'instant' });
		// Read back: the page rounds and clamps what it is given.
		lastWritten = window.scrollY;
		if (t >= 1) finish(true);
		else frame = requestAnimationFrame(step);
	};

	if (Math.abs(distance) < 2 || length <= 0) {
		window.scrollTo({ top: clampScroll(target()), behavior: 'instant' });
		done = true;
		onEnd?.(true);
		return () => {};
	}
	root.style.scrollBehavior = 'auto';
	for (const type of events)
		window.addEventListener(type, interrupt, { capture: true, passive: true });
	window.addEventListener('keydown', onKey, true);
	frame = requestAnimationFrame(step);
	return () => finish(null);
}

/** @param {number} y */
function clampScroll(y) {
	const max = document.documentElement.scrollHeight - window.innerHeight;
	return Math.max(0, Math.min(max, y));
}
