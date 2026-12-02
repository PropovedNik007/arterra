/**
 * The hero name as letters, for the server-rendered letter spans the hero's
 * hover and hold motion moves. Kept apart from helpers.js so the page's entry
 * chunk carries only this, not the scene's helpers.
 */

/**
 * @typedef {object} Letter
 * @property {string} char
 * @property {number} index Position across the whole name, for staggers.
 */

/**
 * Split a name into lines (one per word) of letters, each with its index in
 * the whole name.
 * @param {string} name
 * @returns {Letter[][]}
 */
export function nameLines(name) {
	let index = 0;
	return name
		.trim()
		.split(/\s+/)
		.filter(Boolean)
		.map((word) => Array.from(word, (char) => ({ char, index: index++ })));
}
