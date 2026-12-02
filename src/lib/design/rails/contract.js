/**
 * Pattern rails: a half-transparent rug runner down the right margin of the
 * whole page (PatternRail.svelte, mounted by the root layout). Each rail is an
 * original, procedurally generated motif in the language of Armenian kilims,
 * carpets, embroidery and khachkar interlace; each section has its own.
 *
 * A generator returns plain data for ONE tile of `RAIL_WIDTH` × `RAIL_HEIGHT`
 * units. The runner repeats that tile down the page, so every rail must tile
 * seamlessly: whatever leaves the bottom edge continues at the top edge,
 * motif pitches divide `RAIL_HEIGHT`, and alternating motifs come in even
 * counts. Only the first tile is drawn as live SVG and plays its entrance
 * (from each shape's `motion`, `t` and `len`); the tiles below it are a
 * static background image of the same drawing.
 */

/** Drawing width in SVG user units. */
export const RAIL_WIDTH = 240;
/** Tile height in SVG user units; every motif pitch divides it. */
export const RAIL_HEIGHT = 960;

/**
 * Colours, resolved by PatternRail from the design tokens:
 * `ink` the section accent, `madder` sport red, `coral`, `gold` DIY amber,
 * `indigo` slate blue, `field` graph green, `cream` the heading colour, and
 * `umber`, a dark warm ground for filled carpet fields.
 * @typedef {'ink' | 'madder' | 'coral' | 'gold' | 'indigo' | 'field' | 'cream' | 'umber'} RailTone
 */

/**
 * Entrance of one shape:
 * - `draw`: a stroke is drawn along its length. Browsers restart the dash on
 *   every subpath, so all subpaths of one shape draw at the same time: to
 *   draw things one after another, give each its own shape and a later `t`;
 * - `fade`: opacity only;
 * - `rise`: fades in while moving up 14 units;
 * - `bloom`: scales up from the centre of its own bounding box;
 * - `turn`: like bloom, plus a quarter turn (rosettes);
 * - `sweep-left` / `sweep-right`: grows horizontally from its left / right
 *   edge (a shuttle pass);
 * - `unroll`: grows downwards from its top edge.
 * @typedef {'draw' | 'fade' | 'rise' | 'bloom' | 'turn' | 'sweep-left' | 'sweep-right' | 'unroll'} RailMotion
 */

/**
 * @typedef {object} RailShape
 * @property {string} d SVG path data, absolute commands, inside the rail box.
 * @property {RailTone} tone
 * @property {'fill' | 'stroke'} paint
 * @property {RailMotion} motion
 * @property {number} t Start of the entrance, 0–0.9 of the rail's duration.
 * @property {number} [len] Length of the entrance, 0.05–1 of the duration (default 0.3).
 * @property {number} [width] Stroke width in user units (strokes only, default 2).
 */

/**
 * @typedef {object} Rail
 * @property {string} name
 * @property {number} width Always RAIL_WIDTH.
 * @property {number} height Always RAIL_HEIGHT.
 * @property {number} duration Whole entrance in seconds (1.8–3.6).
 * @property {RailShape[]} shapes Painted in order, back to front.
 */

export const RAIL_TONES = /** @type {const} */ ([
	'ink',
	'madder',
	'coral',
	'gold',
	'indigo',
	'field',
	'cream',
	'umber'
]);

export const RAIL_MOTIONS = /** @type {const} */ ([
	'draw',
	'fade',
	'rise',
	'bloom',
	'turn',
	'sweep-left',
	'sweep-right',
	'unroll'
]);
