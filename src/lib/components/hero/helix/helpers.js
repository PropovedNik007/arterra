/**
 * Pure helpers for the Eye of the Helix hero (no three.js, no GSAP, no DOM),
 * used by the lazily loaded scene and motion modules. The name's letter data
 * for the page lives in letters.js.
 */

/** Ring radius of the arevakhach in toolpath units (its viewBox is 1000 wide). */
export const RING_UNITS = 451;
/** Length of a full press-and-hold, in seconds. */
export const HOLD_SECONDS = 1.8;
/** Below this share of the hold, releasing eases back instead of exploding. */
export const EARLY_RELEASE = 0.25;
/** Longest the bang flash may last, in seconds (rise plus fall). */
export const FLASH_SECONDS = 0.25;

/**
 * Share of the hold over which gravity's first grip arrives (about 90 ms of
 * HOLD_SECONDS): the pull is visible at once, then builds with the charge.
 */
export const GRAVITY_ATTACK = 0.05;
/** Share of gravity that arrives with the first grip; the rest builds with the charge. */
const GRAVITY_GRIP = 0.32;
/** Letters start their deep pull this far apart (share of the hold, last letter first). */
const LETTER_STAGGER = 0.2;
/** How far every letter leans and drifts in the hold's first instant (share of its pull). */
const LETTER_EARLY = 0.06;

/** @param {number} t */
const clamp01 = (t) => Math.min(1, Math.max(0, t));

/**
 * Cubic ease-out on 0..1 (clamped).
 * @param {number} t
 */
export function easeOutCubic(t) {
	const u = 1 - clamp01(t);
	return 1 - u * u * u;
}

/**
 * Gravity of the press-and-hold, from the share of the hold completed: a
 * quick first grip (stars bend, dust stirs, the name leans) within the
 * first GRAVITY_ATTACK of the hold, then a steady build to 1 at the full
 * charge. 0 at rest, never above 1.
 * @param {number} charge 0..1
 */
export function holdGravity(charge) {
	const c = clamp01(charge || 0);
	return Math.min(
		1,
		GRAVITY_GRIP * easeOutCubic(c / GRAVITY_ATTACK) + (1 - GRAVITY_GRIP) * c ** 1.5
	);
}

/**
 * How far one letter of the name is pulled into the sign (0 at rest, 1 in
 * it): every letter leans and drifts a little at once, then they follow
 * one by one, the last letter first (order 0 leads).
 * @param {number} charge 0..1, share of the hold completed
 * @param {number} order 0 for the first letter to go
 * @param {number} count Letters in the name.
 */
export function letterPull(charge, order, count) {
	const c = clamp01(charge || 0);
	const early = LETTER_EARLY * easeOutCubic(c / (GRAVITY_ATTACK * 1.6));
	const start = count > 1 ? clamp01(order / (count - 1)) * LETTER_STAGGER : 0;
	const local = clamp01((c - start) / (1 - LETTER_STAGGER));
	return early + (1 - early) * local * local * local;
}

/**
 * One step of a damped spring (semi-implicit Euler in sub-steps of at most
 * 1/120 s, so a long frame stays stable), in place. Snaps to the target once
 * it is there and still, so a settled spring is exactly at rest.
 * @param {{ x: number, v: number }} s Position and velocity.
 * @param {number} target
 * @param {number} dt seconds (a pause longer than 0.1 s counts as 0.1 s)
 * @param {number} omega Stiffness as angular frequency, rad/s.
 * @param {number} zeta Damping ratio (below 1 overshoots).
 */
export function springStep(s, target, dt, omega, zeta) {
	let left = Math.min(Math.max(dt, 0), 0.1);
	while (left > 1e-6) {
		const h = Math.min(left, 1 / 120);
		s.v += (omega * omega * (target - s.x) - 2 * zeta * omega * s.v) * h;
		s.x += s.v * h;
		left -= h;
	}
	if (Math.abs(target - s.x) < 1e-4 && Math.abs(s.v) < 1e-3) {
		s.x = target;
		s.v = 0;
	}
	return s;
}

/**
 * The sign's drag offset along one axis: where the pointer is, kept at
 * least `margin` inside the hero, minus where the sign rests (px).
 * @param {number} pointer Pointer position, px.
 * @param {number} home The sign's rest position, px.
 * @param {number} size The hero's extent, px.
 * @param {number} margin px
 */
export function dragOffset(pointer, home, size, margin) {
	const m = Math.min(Math.max(margin, 0), size / 2);
	return Math.min(size - m, Math.max(m, pointer)) - home;
}

/**
 * How hard the release explodes, from the share of the hold completed.
 * Null means an early release (no bang, ease back).
 * @param {number} progress 0..1
 */
export function bangPower(progress) {
	if (!(progress >= EARLY_RELEASE)) return null;
	return Math.min(1, 0.35 + Math.min(progress, 1) * 0.65);
}

/**
 * Camera framing that puts the sign's centre on a given pixel and its ring at
 * a given pixel radius, so the WebGL sign lands exactly on the box the static
 * ornament fills.
 * @param {object} input
 * @param {number} input.width Canvas width, CSS px.
 * @param {number} input.height Canvas height, CSS px.
 * @param {{ x: number, y: number, size: number }} input.box Ornament centre and side, canvas px.
 * @param {number} input.fov Vertical field of view, degrees.
 * @param {number} input.radius Ring radius in world units.
 */
export function signFrame({ width, height, box, fov, radius }) {
	const tan = Math.tan((fov * Math.PI) / 360);
	const ringPx = Math.max(1, box.size * (RING_UNITS / 1000));
	return {
		/** Camera distance at which the ring is `ringPx` tall in radius. */
		distance: (radius * height) / (2 * tan * ringPx),
		/** Sign centre's shift from the canvas centre, px (y down). */
		shiftX: box.x - width / 2,
		shiftY: box.y - height / 2,
		/** Sign centre in normalised device coordinates (y up). */
		ndcX: (box.x / width) * 2 - 1,
		ndcY: -((box.y / height) * 2 - 1)
	};
}

/**
 * Parse an SVG path made only of M/m/L/l/H/h/V/v/Z/z into polylines.
 * @param {string} d
 * @returns {[number, number][][]}
 */
export function parsePolylines(d) {
	const tokens = d.match(/[MmLlHhVvZz]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? [];
	/** @type {[number, number][][]} */
	const out = [];
	/** @type {[number, number][] | null} */
	let current = null;
	let cmd = 'M';
	let x = 0;
	let y = 0;
	/** Start of the current subpath: where a close (Z) returns to. */
	let startX = 0;
	let startY = 0;
	let i = 0;
	const num = () => parseFloat(tokens[i++]);
	/** @param {number} nx @param {number} ny */
	const push = (nx, ny) => {
		x = nx;
		y = ny;
		if (!current) {
			current = [[x, y]];
			out.push(current);
		} else current.push([x, y]);
	};
	while (i < tokens.length) {
		const t = tokens[i];
		if (/[A-Za-z]/.test(t)) {
			cmd = t;
			i++;
			if (cmd === 'Z' || cmd === 'z') {
				current = null;
				x = startX;
				y = startY;
			}
			continue;
		}
		switch (cmd) {
			case 'M':
			case 'm': {
				const a = num();
				const b = num();
				current = null;
				push(cmd === 'M' ? a : x + a, cmd === 'M' ? b : y + b);
				startX = x;
				startY = y;
				cmd = cmd === 'M' ? 'L' : 'l';
				break;
			}
			case 'L':
				push(num(), num());
				break;
			case 'l':
				push(x + num(), y + num());
				break;
			case 'H':
				push(num(), y);
				break;
			case 'h':
				push(x + num(), y);
				break;
			case 'V':
				push(x, num());
				break;
			case 'v':
				push(x, y + num());
				break;
			default:
				i++;
		}
	}
	return out;
}

/**
 * One arm of the sign: its outline centred on the sign (y up), and where it
 * rests around the centre.
 * @param {string} d Perimeter path of the arm, in toolpath units.
 */
export function armOutline(d) {
	const poly = parsePolylines(d)[0] ?? [];
	const points = poly.map(([px, py]) => ({ x: px - 500, y: -(py - 500) }));
	const first = points[0];
	const last = points[points.length - 1];
	if (points.length > 2 && Math.hypot(first.x - last.x, first.y - last.y) < 0.01) points.pop();
	let cx = 0;
	let cy = 0;
	for (const p of points) {
		cx += p.x;
		cy += p.y;
	}
	cx /= points.length || 1;
	cy /= points.length || 1;
	return {
		points,
		centroid: { x: cx, y: cy },
		angle: Math.atan2(cy, cx),
		radius: Math.hypot(cx, cy)
	};
}
