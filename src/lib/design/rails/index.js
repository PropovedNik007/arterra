import { braid } from './braid.js';
import { hooks } from './hooks.js';
import { kilim } from './kilim.js';
import { steps } from './steps.js';
import { stitch } from './stitch.js';
import { strap } from './strap.js';

/**
 * Every pattern rail, by name, with the page that shows it. Generators are
 * pure and deterministic, so prerendered and hydrated markup match.
 */
export const RAIL_GENERATORS = /** @type {const} */ ({
	/** Projects: three-strand khachkar strap interlace. */
	strap,
	/** DIY: red and white cross-stitch diamonds. */
	stitch,
	/** Sport: stacked stepped kilim medallions. */
	steps,
	/** About: latch-hooked carpet medallions. */
	hooks,
	/** FAQ: kilim stripes, triangle rows and stepped diamonds. */
	kilim,
	/** Contact: braided cords with rosettes. */
	braid
});

/** @typedef {keyof typeof RAIL_GENERATORS} RailName */

/** @type {Map<string, import('./contract.js').Rail>} */
const cache = new Map();

/**
 * The rail called `name`, generated once per module instance.
 * @param {RailName} name
 */
export function getRail(name) {
	let rail = cache.get(name);
	if (!rail) {
		rail = RAIL_GENERATORS[name]();
		cache.set(name, rail);
	}
	return rail;
}
