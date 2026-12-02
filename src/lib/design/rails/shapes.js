/**
 * Small path builders shared by the rail generators. Every coordinate is
 * rounded to one decimal so the inlined SVG stays compact and deterministic.
 */

/** @param {number} value */
export const r1 = (value) => Math.round(value * 10) / 10;

/**
 * Closed polygon path.
 * @param {Array<[number, number]>} points
 */
export function poly(points) {
	return `M${points.map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L')}Z`;
}

/**
 * Open polyline path.
 * @param {Array<[number, number]>} points
 */
export function line(points) {
	return `M${points.map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L')}`;
}

/** @param {number} x @param {number} y @param {number} w @param {number} h */
export function rect(x, y, w, h) {
	return poly([
		[x, y],
		[x + w, y],
		[x + w, y + h],
		[x, y + h]
	]);
}

/** @param {number} cx @param {number} cy @param {number} rx @param {number} [ry] */
export function diamond(cx, cy, rx, ry = rx) {
	return poly([
		[cx, cy - ry],
		[cx + rx, cy],
		[cx, cy + ry],
		[cx - rx, cy]
	]);
}

/**
 * Kilim-style stepped diamond: `steps` stair steps per quarter, each `sx`
 * wide and `sy` tall, with a flat top and bottom `2 * sx` wide.
 * @param {number} cx
 * @param {number} cy
 * @param {number} steps
 * @param {number} sx
 * @param {number} [sy]
 */
export function steppedDiamond(cx, cy, steps, sx, sy = sx) {
	const top = cy - steps * sy;
	/** @type {Array<[number, number]>} */
	const right = [];
	for (let k = 0; k < steps; k += 1) {
		const x = cx + (k + 1) * sx;
		right.push([x, top + k * sy], [x, top + (k + 1) * sy]);
	}
	for (let k = steps - 1; k >= 0; k -= 1) {
		const x = cx + (k + 1) * sx;
		right.push([x, cy + (steps - 1 - k) * sy], [x, cy + (steps - k) * sy]);
	}
	const left = right.map(([x, y]) => /** @type {[number, number]} */ ([2 * cx - x, y])).reverse();
	return poly([...right, ...left]);
}

/**
 * Start time (0–1 of the rail's duration) for something at height `y`. The
 * first tile of a rail weaves in top to bottom over `span` units; anything
 * lower starts near the end.
 * @param {number} y
 * @param {number} [span]
 */
export function timeAt(y, span = 860) {
	return r1(Math.min(0.85, Math.max(0, (y / span) * 0.8)) * 100) / 100;
}
