import { describe, expect, it } from 'vitest';
import { RAIL_GENERATORS } from './index.js';
import { railForRoute } from './routes.js';

describe('railForRoute', () => {
	it('gives each section its own rail on index and detail pages', () => {
		expect(railForRoute('/projects')).toBe('strap');
		expect(railForRoute('/projects/[id]')).toBe('strap');
		expect(railForRoute('/diy/[id]')).toBe('stitch');
		expect(railForRoute('/sport/[discipline]/[id]')).toBe('steps');
		expect(railForRoute('/about')).toBe('hooks');
		expect(railForRoute('/faq')).toBe('kilim');
		expect(railForRoute('/contact')).toBe('braid');
	});
	it('never repeats a pattern between neighbours in the nav', () => {
		// Header order (Home first), then the footer's site column.
		const order = ['/', '/insights', '/projects', '/diy', '/sport', '/about', '/contact', '/faq'];
		const rails = order.map((id) => railForRoute(id));
		rails.slice(1).forEach((rail, i) => expect(rail).not.toBe(rails[i]));
	});
	it('shows the kilim on home, below the hero', () => {
		expect(railForRoute('/')).toBe('kilim');
	});
	it('shows no rail on /retro, error pages and unknown routes', () => {
		expect(railForRoute('/retro')).toBeNull();
		expect(railForRoute(null)).toBeNull();
		expect(railForRoute('/sitemap.xml')).toBeNull();
	});
	it('only names rails that exist', () => {
		for (const id of [
			'/projects',
			'/insights',
			'/graph',
			'/diy',
			'/sport',
			'/about',
			'/faq',
			'/contact'
		]) {
			expect(Object.keys(RAIL_GENERATORS)).toContain(railForRoute(id));
		}
	});
});
