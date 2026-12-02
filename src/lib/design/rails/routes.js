// Kept apart from index.js so the layout can pick a rail without bundling
// the generators, which load only where the rail is shown.
/**
 * The rail a route shows, by SvelteKit route id. Neighbours in the header
 * and footer nav never share a pattern; each section keeps its
 * pattern on its index and detail pages, and Home shows it below the hero
 * (the full-bleed hero covers it), so the header never shifts between
 * pages. /retro and error pages (no route id) have none.
 * @param {string | null} routeId
 * @returns {import('./index.js').RailName | null}
 */
export function railForRoute(routeId) {
	if (!routeId || routeId.startsWith('/retro')) return null;
	const top = routeId.split('/')[1] ?? '';
	/** @type {Record<string, import('./index.js').RailName>} */
	const bySection = {
		'': 'kilim',
		projects: 'strap',
		insights: 'braid',
		graph: 'braid',
		diy: 'stitch',
		sport: 'steps',
		about: 'hooks',
		faq: 'kilim',
		contact: 'braid'
	};
	return bySection[top] ?? null;
}
