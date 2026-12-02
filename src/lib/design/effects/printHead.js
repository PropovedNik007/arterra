/**
 * The home tab bar's print head (PrintHeadTabs.svelte): the motion it makes
 * when a tab is selected, as Web Animations keyframes. Pure numbers in, plain
 * keyframes out, so every path is testable without a browser.
 *
 * The head is parked over the right end of the active tab's underline (its
 * resting place in CSS, no measurement needed). Selecting a tab moves it into
 * the new tab first, so the motion runs relative to that rest position: it
 * starts where the old head was (dx, dy), travels with a Z-hop, a pendulum
 * swing and a small overshoot-and-settle to the left end of the underline,
 * then extrudes three layers snaking right, left, right, stepping up one layer
 * height each time, and ends at rest (0, 0). The head is a rigid toolhead on a
 * linear rail, so it barely tilts: a degree or so of frame flex under
 * acceleration, and a few px of overshoot as it settles.
 *
 * After the head arrives, a light beam from its nozzle sweeps a scan plane up
 * the tab panel and the panel prints in under it (beamFrames, scanFrames).
 */

/**
 * Shortest and longest travel move, in ms; in between it scales with
 * distance: a deliberate move with real acceleration, never a flick.
 */
export const TRAVEL_MS = { min: 420, max: 580, perPx: 0.24 };

/** Bead layers the head extrudes under a tab. */
export const LAYERS = 3;

/** Share of the travel spent reaching the overshoot; the rest settles back. */
const REACH = 0.8;

/** Samples per travel move (linear between them: smooth at 60 fps). */
const TRAVEL_SAMPLES = 22;

/** The beam fades out over this long once the panel is printed (ms). */
export const BEAM_FADE_MS = 60;

/**
 * Travel time for a move of `distance` px.
 * @param {number} distance
 */
export function travelDuration(distance) {
	const ms = TRAVEL_MS.min + Math.abs(distance) * TRAVEL_MS.perPx;
	return Math.round(Math.min(TRAVEL_MS.max, ms));
}

/**
 * A CSS time ("120ms", "0.12s", " 80 ") in milliseconds; 0 when unreadable.
 * @param {string} value
 */
export function parseDuration(value) {
	const text = String(value ?? '').trim();
	const number = parseFloat(text);
	if (!Number.isFinite(number)) return 0;
	if (text.endsWith('ms')) return number;
	if (text.endsWith('s')) return number * 1000;
	return number;
}

/** @param {number} t */
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
/** @param {number} t */
const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
/** @param {number} value */
const round = (value) => +value.toFixed(2);

/**
 * @param {number} x
 * @param {number} y
 * @param {number} [r] degrees
 */
const at = (x, y, r = 0) =>
	`translate(${round(x)}px, ${round(y)}px)${r ? ` rotate(${round(r)}deg)` : ''}`;

/**
 * @typedef {{ x: number, y: number, r: number }} Pose
 * @typedef {{
 *   dx: number, dy?: number, width: number, layer: number, layerHeight: number,
 *   hop: number, tilt?: number
 * }} Move
 *   dx, dy: where the head starts, relative to its new rest position (px);
 *   width: the underline's width (px); layer: ms per layer;
 *   layerHeight: px per layer; hop: Z-hop height during travel (px);
 *   tilt: the frame flex at full acceleration (degrees).
 */

/**
 * The head's pose at any time of a print move, for the head itself and for
 * everything synced to it (ghosts, lit rail ticks, sparks, the beam apex).
 * @param {Move} move
 */
export function printMotion({ dx, dy = 0, width, layer, layerHeight, hop, tilt = 1.2 }) {
	const start = -width;
	const distance = start - dx;
	const direction = distance < 0 ? -1 : 1;
	const overshoot = direction * Math.min(6, Math.max(2, Math.abs(distance) * 0.02));
	const travel = travelDuration(distance);
	const duration = travel + LAYERS * layer;
	/** The bottom layer: the head prints it lowest. */
	const bottom = (LAYERS - 1) * layerHeight;

	/**
	 * @param {number} ms time since the click
	 * @returns {Pose}
	 */
	function pose(ms) {
		const t = Math.max(0, Math.min(duration, ms));
		if (t < travel) {
			const u = t / travel;
			if (u <= REACH) {
				// G0: accelerate, hop, decelerate into the overshoot; the frame
				// flexes a little back, then forward.
				const s = u / REACH;
				const p = easeInOutCubic(s);
				return {
					x: dx + (distance + overshoot) * p,
					y: dy + (bottom - dy) * p - hop * Math.sin(Math.PI * s),
					r: direction * tilt * Math.sin(2 * Math.PI * s)
				};
			}
			// Settle back from the overshoot with a small counter-flex.
			const s = (u - REACH) / (1 - REACH);
			return {
				x: start + overshoot * (1 - easeInOutSine(s)),
				y: bottom,
				r: -direction * tilt * 0.35 * Math.sin(2 * Math.PI * s)
			};
		}
		// G1: one pass per layer, alternating direction, each a layer higher.
		const index = Math.min(LAYERS - 1, Math.floor((t - travel) / layer));
		const progress = Math.min(1, (t - travel - index * layer) / layer);
		const from = index % 2 === 0 ? start : 0;
		const to = index % 2 === 0 ? 0 : start;
		return { x: from + (to - from) * progress, y: (LAYERS - 1 - index) * layerHeight, r: 0 };
	}

	return { pose, travel, duration, start, direction };
}

/**
 * Keyframes for the head's travel and extrusion.
 * @param {Move} move
 * @returns {{ keyframes: Keyframe[], duration: number, travel: number, pose: (ms: number) => Pose, direction: number }}
 */
export function printPath(move) {
	const motion = printMotion(move);
	const { travel, duration, pose } = motion;
	/** @param {number} ms */
	const offset = (ms) => +(ms / duration).toFixed(4);
	/** @type {Keyframe[]} */
	const keyframes = [];
	for (let index = 0; index <= TRAVEL_SAMPLES; index += 1) {
		const ms = (travel * index) / TRAVEL_SAMPLES;
		const { x, y, r } = pose(ms);
		keyframes.push({ offset: offset(ms), transform: at(x, y, r) });
	}
	// G1 passes: straight lines, so their ends are enough.
	for (let index = 0; index < LAYERS; index += 1) {
		const end = travel + (index + 1) * move.layer;
		const { x, y } = pose(end - 0.001);
		keyframes.push({ offset: offset(end), transform: at(x, y) });
		if (index < LAYERS - 1) {
			// Step up one layer at the turn.
			const next = pose(end + 0.001);
			keyframes.push({ offset: offset(end + 0.001), transform: at(next.x, next.y) });
		}
	}
	keyframes[keyframes.length - 1] = { offset: 1, transform: at(0, 0) };
	return { keyframes, duration, travel, pose, direction: motion.direction };
}

/**
 * A ghost of the head trailing the travel move (motion blur): the travel
 * part of the path, lagging and faint, fading in and out.
 * @param {(ms: number) => Pose} pose
 * @param {number} travel ms
 * @param {number} peak opacity at its strongest
 * @returns {Keyframe[]}
 */
export function ghostFrames(pose, travel, peak) {
	/** @type {Keyframe[]} */
	const keyframes = [];
	for (let index = 0; index <= TRAVEL_SAMPLES; index += 1) {
		const u = index / TRAVEL_SAMPLES;
		const { x, y, r } = pose(travel * u);
		// Strongest at full speed (mid-move), gone at both ends.
		const opacity = round(peak * Math.sin(Math.PI * Math.min(1, u / REACH)) ** 1.5);
		keyframes.push({ offset: +u.toFixed(4), transform: at(x, y, r), opacity });
	}
	return keyframes;
}

/**
 * The lit window of rail ticks following the head across the rail: a
 * clip-path inset (px from each side of a `width`-wide strip) around the
 * head's x, trailing behind it, held for `tail` ms after it arrives.
 * @param {{ pose: (ms: number) => Pose, travel: number, tail: number, restX: number, width: number, direction: number, lead?: number, trail?: number }} rail
 * @returns {Keyframe[]}
 */
export function tickFrames({ pose, travel, tail, restX, width, direction, lead = 14, trail = 90 }) {
	const total = travel + tail;
	/** @type {Keyframe[]} */
	const keyframes = [];
	for (let index = 0; index <= TRAVEL_SAMPLES; index += 1) {
		const ms = (travel * index) / TRAVEL_SAMPLES;
		const x = restX + pose(ms).x;
		const left = direction > 0 ? x - trail : x - lead;
		const right = direction > 0 ? x + lead : x + trail;
		keyframes.push({
			offset: +(ms / total).toFixed(4),
			clipPath: `inset(-3px ${round(Math.max(0, width - right))}px -3px ${round(Math.max(0, left))}px)`,
			opacity: index === 0 ? 0 : 1
		});
	}
	const last = keyframes[keyframes.length - 1];
	keyframes.push({ offset: 1, clipPath: last.clipPath, opacity: 0 });
	return keyframes;
}

/**
 * One spark's ballistic flight from the nozzle: thrown at (vx, vy) px/s,
 * pulled down by gravity, a streak turned along its velocity that shrinks
 * and fades.
 * @param {{ x: number, y: number, vx: number, vy: number, gravity: number, life: number, samples?: number }} spark
 *   x, y: start (px); life: ms
 * @returns {Keyframe[]}
 */
export function sparkFrames({ x, y, vx, vy, gravity, life, samples = 9 }) {
	/** @type {Keyframe[]} */
	const keyframes = [];
	for (let index = 0; index <= samples; index += 1) {
		const u = index / samples;
		const t = (life * u) / 1000;
		const angle = (Math.atan2(vy + gravity * t, vx) * 180) / Math.PI;
		keyframes.push({
			offset: +u.toFixed(4),
			transform: `${at(x + vx * t, y + vy * t + 0.5 * gravity * t * t)} rotate(${round(angle)}deg) scale(${round(1 - 0.6 * u)})`,
			opacity: index === 0 ? 1 : round(1 - u ** 2.2)
		});
	}
	return keyframes;
}

/**
 * A small seeded random generator (mulberry32), so a spark spray can be
 * reproduced in tests.
 * @param {number} seed
 */
export function seededRandom(seed) {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * The sparks of one print: a burst where the nozzle touches down, then a
 * spray along the three passes, every one gone by `end`.
 * @param {{ count: number, pose: (ms: number) => Pose, travel: number, layer: number, end: number, random: () => number, gravity?: number }} spray
 * @returns {{ delay: number, keyframes: Keyframe[], duration: number }[]}
 */
export function sparkSpray({ count, pose, travel, layer, end, random, gravity = 1400 }) {
	const burst = Math.ceil(count * 0.4);
	/** @param {number} low @param {number} high */
	const between = (low, high) => low + (high - low) * random();
	const sparks = [];
	for (let index = 0; index < count; index += 1) {
		const isBurst = index < burst;
		const delay = isBurst
			? travel + between(0, 40)
			: travel + ((index - burst + random()) / (count - burst)) * LAYERS * layer;
		const { x, y } = pose(delay);
		const life = Math.max(
			120,
			Math.min(isBurst ? between(420, 560) : between(260, 420), end - delay)
		);
		const keyframes = sparkFrames({
			x,
			y,
			vx: isBurst ? between(-240, 240) : between(-150, 150),
			vy: isBurst ? between(-430, -220) : between(-320, -140),
			gravity,
			life
		});
		sparks.push({ delay: Math.round(delay), keyframes, duration: Math.round(life) });
	}
	return sparks;
}

/**
 * The beam from the nozzle down to the rising scan plane, and the hot fan
 * rastering each layer, as clip-path polygons over a box `width` wide whose
 * top is the nozzle tip at rest. The scan plane starts `band` px below the
 * bar (at the bottom of the screen) and rises to the bar's lower edge
 * (`barGap` px below the tip) over `panel` ms; the apex follows the head.
 * @param {{ pose: (ms: number) => Pose, travel: number, panel: number, tipX: number, width: number, band: number, barGap: number, sweeps?: number, samples?: number }} beam
 */
export function beamFrames({
	pose,
	travel,
	panel,
	tipX,
	width,
	band,
	barGap,
	sweeps = 4,
	samples = 36
}) {
	const total = panel + BEAM_FADE_MS;
	const fan = Math.max(28, width * 0.07);
	/** @type {Keyframe[]} */
	const plane = [];
	/** @type {Keyframe[]} */
	const hot = [];
	/** @type {number[]} */
	const spot = [];
	for (let index = 0; index <= samples; index += 1) {
		const u = index / samples;
		const ms = panel * u;
		const head = pose(travel + ms);
		const apex = `${round(tipX + head.x)}px ${round(head.y)}px`;
		const base = round(barGap + band * (1 - u));
		// The hot spot rasters back and forth, `sweeps` passes in all.
		const phase = (u * sweeps) % 2;
		const across = phase <= 1 ? phase : 2 - phase;
		const centre = fan + (width - 2 * fan) * easeInOutSine(across);
		spot.push(centre);
		const offset = +((ms / total) * 1).toFixed(4);
		const opacity = index === 0 ? 0 : 1;
		plane.push({
			offset,
			clipPath: `polygon(${apex}, ${round(width)}px ${base}px, 0px ${base}px)`,
			opacity
		});
		hot.push({
			offset,
			clipPath: `polygon(${apex}, ${round(centre + fan)}px ${base}px, ${round(centre - fan)}px ${base}px)`,
			opacity
		});
	}
	for (const frames of [plane, hot]) {
		frames.push({ ...frames[frames.length - 1], offset: 1, opacity: 0 });
	}
	return { plane, hot, spot, duration: total };
}

/**
 * The scan line itself: it waits at the bottom of the screen as the build
 * plate while the head travels (a dim line), then rises with the beam, its
 * hot spot following the fan. Timed from the click.
 * @param {{ travel: number, panel: number, band: number, spot: number[], width: number }} scan
 */
export function scanFrames({ travel, panel, band, spot, width }) {
	const total = travel + panel + BEAM_FADE_MS;
	/** @param {number} ms */
	const offset = (ms) => +(ms / total).toFixed(4);
	/** @type {Keyframe[]} */
	const line = [
		{ offset: 0, transform: `translateY(${round(band)}px)`, opacity: 0 },
		{ offset: offset(travel * 0.45), transform: `translateY(${round(band)}px)`, opacity: 0.4 }
	];
	/** @type {Keyframe[]} */
	const hot = [{ offset: 0, transform: `translateX(${round(spot[0])}px)`, opacity: 0 }];
	const samples = spot.length - 1;
	spot.forEach((centre, index) => {
		const ms = travel + (panel * index) / samples;
		line.push({
			offset: offset(ms),
			transform: `translateY(${round(band * (1 - index / samples))}px)`,
			opacity: 1
		});
		hot.push({
			offset: offset(ms),
			transform: `translateX(${round(Math.max(0, Math.min(width, centre)))}px)`,
			opacity: 1
		});
	});
	line.push({ ...line[line.length - 1], offset: 1, opacity: 0 });
	hot.push({ ...hot[hot.length - 1], offset: 1, opacity: 0 });
	return { line, hot, duration: total };
}

/**
 * Where the head eases while another tab is previewed: a short way along the
 * track toward it (capped, so it never seems to sit under another tab; the
 * dashed line carries the distance), with a hint of lean, as CSS lengths.
 * @param {number} distance px from the head's rest position to the target
 * @param {{ reach?: number, maxReach?: number, tilt?: number, lift?: number }} [options]
 */
export function lean(distance, { reach = 0.2, maxReach = 16, tilt = 1.5, lift = 0 } = {}) {
	const direction = Math.sign(distance);
	const x = direction * Math.min(Math.abs(distance) * reach, maxReach);
	return {
		x: `${+x.toFixed(1) || 0}px`,
		y: `${-lift || 0}px`,
		rotate: `${direction * tilt || 0}deg`
	};
}

/**
 * The tab a key moves focus to in a tablist of `count` tabs (WAI-ARIA tabs:
 * arrows wrap, Home and End jump to the ends), or null when the key is not
 * one of those or carries Alt, Ctrl or Meta (browser shortcuts).
 * @param {{ key: string, altKey?: boolean, ctrlKey?: boolean, metaKey?: boolean }} event
 * @param {number} index the focused tab
 * @param {number} count
 * @returns {number | null}
 */
export function nextTabIndex(event, index, count) {
	if (count <= 0 || event.altKey || event.ctrlKey || event.metaKey) return null;
	if (event.key === 'ArrowRight') return (index + 1) % count;
	if (event.key === 'ArrowLeft') return (index - 1 + count) % count;
	if (event.key === 'Home') return 0;
	if (event.key === 'End') return count - 1;
	return null;
}

/**
 * The bar's small G-code readout (decorative, aria-hidden).
 * @param {'parked' | 'travel' | 'print'} kind
 * @param {number} index tab index (the tool number)
 */
export function readout(kind, index) {
	if (kind === 'travel') return `G0 X${index} · travel`;
	if (kind === 'print') return `G1 X${index} E3 · print`;
	return `T${index} · parked`;
}
