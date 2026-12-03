/**
 * The station fragment behind the home tab bar (TrussFragment.svelte): one
 * long truss segment drawn as a slicer preview, in the hero sign's toolpath
 * style. Everything is computed once, here, as SVG path data, so the
 * fragment is server-rendered and costs nothing while idle.
 *
 * Units: the tab grid is 800 units wide (two square bays per tab, so every
 * tab label hangs from a node), x to the right from the grid's left edge, y
 * down, the track (the truss's front lower chord, drawn by the tab bar
 * itself) at y = 0, z into the screen. A fixed camera above the truss gives a
 * gentle 3/4 perspective; the front face (z = 0) projects onto itself, so it
 * stays pinned to the track at any size.
 *
 * Three depth layers (front, mid, back) let the page shift the deeper ones a
 * few pixels for parallax. Each layer has perimeters (cream lines with a warm
 * glow), soft perimeters (diagonals and the far face, dimmer), orange frames
 * (the solar arrays) over a faint tint (their cells), infill (fine hatching),
 * travel moves (gold dashes) and seams (gold dots), like the hero's toolpath preview.
 * Two solar wings, each its own shape: on the left a mast with blankets up
 * and down, on the right a boom along the depth axis with one blanket
 * toward the viewer (front layer) and one behind the truss (back layer).
 */

/** One bay, the truss depth and height (units). */
export const BAY = 100;
export const DEPTH = 100;

/** The drawing's extent in units (the tab grid spans x 0..800). */
export const VIEW = { x: -600, y: -640, width: 2000, height: 840 };

/** The camera: centre of projection (x, y) and its distance in front of the front face. */
export const CAMERA = { x: 400, y: -480, distance: 900 };

/** Bays drawn, left to right (x = k * BAY). */
const FIRST_BAY = -6;
const LAST_BAY = 13;

/**
 * The solar array wing's mast (x, units from the grid's left edge) and each
 * blanket's span along its boom, from the mast (units).
 */
export const WING = { x: 32, blanket: /** @type {[number, number]} */ ([9, 58]) };

/**
 * The left wing's root: how tall its gimbal box is and where its upper
 * blankets start (units above the top chord), low enough that they stay on
 * screen until the head lands.
 */
export const WING_ROOT = { gimbal: 12, blanket: 24 };

/**
 * The solar array wing on the right, turned the other way: a rotary joint
 * on the top face and a short boom along the depth axis, with one blanket
 * reaching toward the viewer and one away behind the truss. The boom's
 * pivot (x, y, z), its pitch (degrees, the near end up), each blanket's
 * span along the boom from the pivot (units), its width either side of the
 * boom and its beta tilt (degrees, about the boom).
 */
export const RIGHT_WING = {
	x: 810,
	y: -172,
	z: 50,
	pitch: 9,
	near: /** @type {[number, number]} */ ([80, 420]),
	far: /** @type {[number, number]} */ ([80, 470]),
	half: 27,
	beta: 22
};

/**
 * A point of the right wing: s along the boom from the pivot (positive into
 * the screen, so the far blanket), t across it (positive to the right).
 * @param {number} s
 * @param {number} t
 * @returns {[number, number, number]}
 */
export function rightWingPoint(s, t) {
	const pitch = (RIGHT_WING.pitch * Math.PI) / 180;
	const beta = (RIGHT_WING.beta * Math.PI) / 180;
	// The boom: into the screen and a little down (so its near end rises).
	const ay = Math.sin(pitch);
	const az = Math.cos(pitch);
	// Across the boom, turned by beta about it (right and up, a touch back).
	const wx = Math.cos(beta);
	const wy = -Math.sin(beta) * az;
	const wz = Math.sin(beta) * ay;
	return [RIGHT_WING.x + t * wx, RIGHT_WING.y + s * ay + t * wy, RIGHT_WING.z + s * az + t * wz];
}

/** Where the drawing stops above (the left solar wing leaves the frame). */
const TOP = VIEW.y - 40;

/** @typedef {[number, number, number]} Point3 */
/** @typedef {'front' | 'mid' | 'back'} Depth */
/** @typedef {'per' | 'soft' | 'orange' | 'cell' | 'inf' | 'trav' | 'seams'} Kind */
/** @typedef {Record<Kind, string>} Layer */

/**
 * Project a point onto the screen plane (z = 0).
 * @param {Point3} point
 * @param {{ x: number, y: number, distance: number }} [camera]
 * @returns {[number, number]}
 */
export function project([x, y, z], camera = CAMERA) {
	const scale = camera.distance / (camera.distance + z);
	return [camera.x + (x - camera.x) * scale, camera.y + (y - camera.y) * scale];
}

/** @param {number} value */
const n = (value) => {
	const text = value.toFixed(1);
	return text.endsWith('.0') ? text.slice(0, -2) : text === '-0' ? '0' : text;
};

/** @param {[number, number]} point */
const pt = ([x, y]) => `${n(x)} ${n(y)}`;

/**
 * A polyline (or polygon) as path data.
 * @param {[number, number][]} points
 * @param {boolean} closed
 */
function polyline(points, closed) {
	return `M${points.map(pt).join('L')}${closed ? 'Z' : ''}`;
}

/** Collects path data per depth layer and kind. */
function createCanvas() {
	/** @type {Record<Depth, Record<Kind, string[]>>} */
	const parts = {
		front: { per: [], soft: [], orange: [], cell: [], inf: [], trav: [], seams: [] },
		mid: { per: [], soft: [], orange: [], cell: [], inf: [], trav: [], seams: [] },
		back: { per: [], soft: [], orange: [], cell: [], inf: [], trav: [], seams: [] }
	};
	return {
		parts,
		/** @param {Depth} depth @param {Kind} kind @param {string} d */
		add(depth, kind, d) {
			parts[depth][kind].push(d);
		}
	};
}

/**
 * Build the fragment.
 * @returns {{ view: typeof VIEW, layers: Record<Depth, Layer>, nodes: number[] }}
 */
export function buildTruss() {
	const canvas = createCanvas();
	const yTop = -BAY;
	const yBottom = 0;
	const z = DEPTH;

	/**
	 * A strut as a slicer island: its two perimeter lines and closed ends;
	 * chords also get a fine zigzag infill between them.
	 * @param {Depth} depth
	 * @param {Point3} a
	 * @param {Point3} b
	 * @param {number} half half-width (units, at the front face)
	 * @param {{ soft?: boolean, chord?: boolean }} [options]
	 */
	function strut(depth, a, b, half, { soft = false, chord = false } = {}) {
		const pa = project(a);
		const pb = project(b);
		const dx = pb[0] - pa[0];
		const dy = pb[1] - pa[1];
		const length = Math.hypot(dx, dy) || 1;
		const nx = -dy / length;
		const ny = dx / length;
		const ha = (half * CAMERA.distance) / (CAMERA.distance + a[2]);
		const hb = (half * CAMERA.distance) / (CAMERA.distance + b[2]);
		/** @type {[number, number][]} */
		const outline = [
			[pa[0] + nx * ha, pa[1] + ny * ha],
			[pb[0] + nx * hb, pb[1] + ny * hb],
			[pb[0] - nx * hb, pb[1] - ny * hb],
			[pa[0] - nx * ha, pa[1] - ny * ha]
		];
		canvas.add(depth, soft ? 'soft' : 'per', polyline(outline, true));
		if (!chord) return;
		const steps = Math.max(2, Math.round(length / 7));
		/** @type {[number, number][]} */
		const zigzag = [];
		for (let index = 0; index <= steps; index += 1) {
			const u = index / steps;
			const side = index % 2 === 0 ? 0.55 : -0.55;
			const h = ha + (hb - ha) * u;
			zigzag.push([pa[0] + dx * u + nx * h * side, pa[1] + dy * u + ny * h * side]);
		}
		canvas.add(depth, 'inf', polyline(zigzag, false));
	}

	/** @param {Depth} depth @param {Point3} at @param {number} [r] */
	function seam(depth, at, r = 1.6) {
		const [x, y] = project(at);
		canvas.add(
			depth,
			'seams',
			`M${n(x - r)} ${n(y)}a${r} ${r} 0 1 0 ${n(2 * r)} 0a${r} ${r} 0 1 0 ${n(-2 * r)} 0`
		);
	}

	/**
	 * A flat face (origin, two edge vectors) as nested perimeters with 45°
	 * infill, like a printed plate.
	 * @param {Depth} depth
	 * @param {Point3} origin
	 * @param {Point3} u
	 * @param {Point3} v
	 * @param {{ kind?: Kind, flip?: boolean, step?: number, inset?: number }} [options]
	 */
	function face(depth, origin, u, v, { kind = 'per', flip = false, step = 6.5, inset = 3 } = {}) {
		/** @param {number} s @param {number} t @returns {Point3} */
		const at = (s, t) => [
			origin[0] + u[0] * s + v[0] * t,
			origin[1] + u[1] * s + v[1] * t,
			origin[2] + u[2] * s + v[2] * t
		];
		const lu = Math.hypot(...u);
		const lv = Math.hypot(...v);
		const corners = /** @type {[number, number][]} */ ([
			[0, 0],
			[1, 0],
			[1, 1],
			[0, 1]
		]);
		canvas.add(
			depth,
			kind,
			polyline(
				corners.map(([s, t]) => project(at(s, t))),
				true
			)
		);
		const iu = inset / lu;
		const iv = inset / lv;
		canvas.add(
			depth,
			kind,
			polyline(
				corners.map(([s, t]) => project(at(s ? 1 - iu : iu, t ? 1 - iv : iv))),
				true
			)
		);
		const width = lu - 2 * inset;
		const height = lv - 2 * inset;
		for (let d = step; d < width + height; d += step) {
			const s0 = Math.max(0, d - height);
			const s1 = Math.min(width, d);
			const t0 = flip ? height - (d - s0) : d - s0;
			const t1 = flip ? height - (d - s1) : d - s1;
			canvas.add(
				depth,
				'inf',
				polyline(
					[
						project(at((inset + s0) / lu, (inset + t0) / lv)),
						project(at((inset + s1) / lu, (inset + t1) / lv))
					],
					false
				)
			);
		}
		seam(depth, origin, 1.3);
	}

	/**
	 * An equipment box on the truss's top face: its front, top and the side
	 * that faces the middle of the grid.
	 * @param {number} xa
	 * @param {number} xb
	 * @param {number} h
	 * @param {number} za
	 * @param {number} zb
	 */
	function box(xa, xb, h, za, zb) {
		const y0 = yTop - h;
		face('mid', [xa, y0, za], [xb - xa, 0, 0], [0, h, 0]);
		face('mid', [xa, y0, za], [xb - xa, 0, 0], [0, 0, zb - za], { flip: true });
		const side = (xa + xb) / 2 > CAMERA.x ? xa : xb;
		face('mid', [side, y0, za], [0, 0, zb - za], [0, h, 0]);
		return /** @type {Point3} */ ([(xa + xb) / 2, y0, (za + zb) / 2]);
	}

	// The truss: square bays, chords, verticals, cross members and bracing.
	/** @type {number[]} */
	const nodes = [];
	for (let k = FIRST_BAY; k <= LAST_BAY; k += 1) {
		const x0 = k * BAY;
		const x1 = x0 + BAY;
		nodes.push(x0);
		// The front lower chord is the tab bar's own track.
		strut('front', [x0, yTop, 0], [x1, yTop, 0], 2.6, { chord: true });
		strut('front', [x0, yTop, 0], [x0, yBottom, 0], 1.8);
		strut(
			'front',
			k % 2 === 0 ? [x0, yTop, 0] : [x0, yBottom, 0],
			k % 2 === 0 ? [x1, yBottom, 0] : [x1, yTop, 0],
			1.2,
			{ soft: true }
		);
		strut('back', [x0, yTop, z], [x1, yTop, z], 2.4, { chord: true, soft: true });
		strut('back', [x0, yBottom, z], [x1, yBottom, z], 2.4, { chord: true, soft: true });
		strut('back', [x0, yTop, z], [x0, yBottom, z], 1.6, { soft: true });
		strut(
			'back',
			k % 2 === 0 ? [x0, yBottom, z] : [x0, yTop, z],
			k % 2 === 0 ? [x1, yTop, z] : [x1, yBottom, z],
			1.1,
			{ soft: true }
		);
		strut('mid', [x0, yTop, 0], [x0, yTop, z], 1.6);
		strut('mid', [x0, yBottom, 0], [x0, yBottom, z], 1.4, { soft: true });
		strut('mid', [x0, yTop, 0], [x1, yTop, z], 1.1, { soft: true });
		if (k % 2 === 0) seam('front', [x0, yTop, 0]);
	}

	// Equipment boxes on the top face.
	const boxes = [box(125, 180, 20, 18, 70), box(335, 430, 27, 12, 82), box(620, 675, 17, 30, 85)];

	/**
	 * A solar blanket: an orange frame and an inner frame over a tint of
	 * cells, the stowage box at its root, cell rows and strings as infill,
	 * a seam at the root. `at(s, t)` maps the blanket's length (s, from the
	 * root s0 to the far end s1) and width (t0 to t1) into the drawing.
	 * @param {Depth} depth
	 * @param {(s: number, t: number) => Point3} at
	 * @param {[number, number]} span s0 (the root) and s1 (the far end)
	 * @param {[number, number]} width t0 and t1
	 * @param {{ row?: number }} [options] cell row pitch along s
	 */
	function blanket(depth, at, [s0, s1], [t0, t1], { row = 19 } = {}) {
		const dir = Math.sign(s1 - s0);
		/** @param {number} s @param {number} t */
		const p = (s, t) => project(at(s, t));
		const outline = polyline([p(s0, t0), p(s0, t1), p(s1, t1), p(s1, t0)], true);
		canvas.add(depth, 'orange', outline);
		// The blanket's cells, as a faint tint, so the wing reads at a glance.
		canvas.add(depth, 'cell', outline);
		canvas.add(
			depth,
			'orange',
			polyline(
				[p(s0 + 4 * dir, t0 + 4), p(s0 + 4 * dir, t1 - 4), p(s1, t1 - 4), p(s1, t0 + 4)],
				true
			)
		);
		// The stowage box at the root.
		canvas.add(
			depth,
			'orange',
			polyline([p(s0, t0), p(s0, t1), p(s0 - 12 * dir, t1), p(s0 - 12 * dir, t0)], true)
		);
		// Cell rows and strings.
		for (let s = s0 + 20 * dir; dir * (s1 - s) > 0; s += row * dir) {
			canvas.add(depth, 'inf', polyline([p(s, t0 + 5), p(s, t1 - 5)], false));
		}
		for (let column = 1; column < 5; column += 1) {
			const t = t0 + ((t1 - t0) * column) / 5;
			canvas.add(depth, 'inf', polyline([p(s0 + 5 * dir, t), p(s1, t)], false));
		}
		seam(depth, at(s0, t0));
	}

	// The root of a solar array wing on the left: a mast through a gimbal box,
	// two orange-framed blankets rising out of frame, one more hanging below.
	// It stands over the first tab's left part, so both blankets are in the
	// frame from 1024px up (the window's edge is 13 to 40 units left of the
	// grid there), the lower one and the mast clear of the first label
	// (about 67 units in); the upper ones rise well above the labels, from
	// a low gimbal so they stay on screen until the head lands.
	const wingX = WING.x;
	const wingZ = 50;
	const angle = (34 * Math.PI) / 180;
	const ux = Math.cos(angle);
	const uz = Math.sin(angle);
	const gimbal = box(wingX - 22, wingX + 22, WING_ROOT.gimbal, 20, 80);
	strut('back', [wingX, yTop - WING_ROOT.gimbal, wingZ], [wingX, TOP, wingZ], 2.2, { chord: true });
	strut('back', [wingX, yBottom + 4, wingZ], [wingX, VIEW.y + VIEW.height + 40, wingZ], 2.2, {
		chord: true
	});
	/** @param {number} y @param {number} u @returns {Point3} */
	const mast = (y, u) => [wingX + u * ux, y, wingZ + u * uz];
	const [inner, outer] = WING.blanket;
	const upper = yTop - WING_ROOT.blanket;
	blanket('back', mast, [upper, TOP], [-outer, -inner]);
	blanket('back', mast, [upper, TOP], [inner, outer]);
	blanket('back', mast, [yBottom + 40, VIEW.y + VIEW.height + 40], [-outer, -inner - 2]);

	// The wing on the right does not mirror it: a rotary joint on the top
	// face, a short pylon up to a boom along the depth axis, and two
	// blankets on that boom, one reaching toward the viewer (the front
	// layer, so the fly-by moves it most) and one away behind the truss
	// (the back layer). Each is tilted a little about the boom, so both
	// read as foreshortened panels on a diagonal: the near one down to the
	// right, above the bar and right of the last label, out of frame; the
	// far one up to the left, over the last bays.
	const jointTop = yTop - 22;
	const joint = box(RIGHT_WING.x - 20, RIGHT_WING.x + 20, yTop - jointTop, 26, 74);
	strut('mid', [RIGHT_WING.x, jointTop, RIGHT_WING.z], rightWingPoint(0, 0), 2.2, { chord: true });
	const [nearRoot, nearEnd] = RIGHT_WING.near;
	const [farRoot] = RIGHT_WING.far;
	// The boom, between the two stowage boxes.
	strut('mid', rightWingPoint(12 - nearRoot, 0), rightWingPoint(farRoot - 12, 0), 2.4, {
		chord: true
	});
	// The boom's clamp plate on the pylon, and two braces down to the joint.
	/** @param {Point3} p @param {Point3} q @returns {Point3} */
	const minus = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
	const clamp = rightWingPoint(-10, -12);
	face('mid', clamp, minus(rightWingPoint(-10, 12), clamp), minus(rightWingPoint(10, -12), clamp), {
		inset: 2.5,
		step: 5
	});
	for (const side of [-1, 1]) {
		const foot = /** @type {Point3} */ ([RIGHT_WING.x, jointTop, RIGHT_WING.z + 16 * side]);
		strut('mid', rightWingPoint(40 * side, 0), foot, 1.1, { soft: true });
	}
	const half = RIGHT_WING.half;
	blanket('front', rightWingPoint, [-nearRoot, -nearEnd], [-half, half], { row: 24 });
	blanket('back', rightWingPoint, RIGHT_WING.far, [-half, half], { row: 24 });
	seam('mid', rightWingPoint(0, 0));

	// A ribbed radiator under the right end, angled down and back from the
	// far bottom chord, right of the readout, leaving the frame below.
	const radX = 990;
	const along = /** @type {Point3} */ ([0.3, 0.8, 0.52]);
	const across = /** @type {Point3} */ ([0.8, -0.6, 0]);
	const radLength = 300;
	const radWidth = 24;
	/** @param {number} s @param {number} t @returns {[number, number]} */
	const rad = (s, t) =>
		project([
			radX + along[0] * s + across[0] * t,
			yBottom + 6 + along[1] * s + across[1] * t,
			z + along[2] * s + across[2] * t
		]);
	canvas.add(
		'back',
		'per',
		polyline(
			[rad(0, -radWidth), rad(0, radWidth), rad(radLength, radWidth), rad(radLength, -radWidth)],
			true
		)
	);
	canvas.add(
		'back',
		'per',
		polyline(
			[
				rad(4, -radWidth + 4),
				rad(4, radWidth - 4),
				rad(radLength, radWidth - 4),
				rad(radLength, -radWidth + 4)
			],
			true
		)
	);
	canvas.add('back', 'soft', polyline([rad(0, 0), rad(radLength, 0)], false));
	for (let s = 12; s < radLength; s += 11) {
		canvas.add('back', 'inf', polyline([rad(s, -radWidth + 5), rad(s, radWidth - 5)], false));
	}
	const radRoot = /** @type {Point3} */ ([radX, yBottom + 6, z]);
	seam('back', radRoot);

	// Travel moves between the islands, like the hero's dashed hops.
	/** @param {Point3} p @param {Point3} q */
	const hop = (p, q) => {
		/** @type {Point3} */
		const mid = [(p[0] + q[0]) / 2, Math.min(p[1], q[1]) - 18, (p[2] + q[2]) / 2];
		canvas.add('mid', 'trav', polyline([project(p), project(mid), project(q)], false));
	};
	hop(gimbal, boxes[0]);
	hop(boxes[0], boxes[1]);
	hop(boxes[1], boxes[2]);
	hop(boxes[2], joint);

	/** @type {Record<Depth, Layer>} */
	const layers = /** @type {Record<Depth, Layer>} */ ({});
	for (const depth of /** @type {Depth[]} */ (['front', 'mid', 'back'])) {
		layers[depth] = /** @type {Layer} */ (
			Object.fromEntries(
				Object.entries(canvas.parts[depth]).map(([kind, list]) => [kind, list.join('')])
			)
		);
	}
	return { view: VIEW, layers, nodes };
}

/** The fragment, built once per process (it never changes). */
export const truss = buildTruss();
