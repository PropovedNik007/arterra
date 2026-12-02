import { diamond, line, poly, rect, steppedDiamond, timeAt } from './shapes.js';
import { RAIL_HEIGHT, RAIL_WIDTH } from './contract.js';

/**
 * Kilim bands (FAQ): stripes, rows of triangles and stepped diamond
 * medallions between two sawtooth selvedges, like a flat-woven Armenian
 * kilim runner. Woven in from the top: stripes pass left and right like the
 * shuttle, triangles rise row by row and medallions bloom from their centres.
 * @returns {import('./contract.js').Rail}
 */
export function kilim() {
	const W = RAIL_WIDTH;
	const H = RAIL_HEIGHT;
	/** @type {import('./contract.js').RailShape[]} */
	const shapes = [];

	// Selvedges: small inward triangles, alternating cream and madder, in
	// groups of eight so each group rises as one.
	const tooth = 16;
	for (let group = 0; group * tooth * 8 < H; group += 1) {
		/** @type {Record<'cream' | 'madder', string[]>} */
		const parts = { cream: [], madder: [] };
		for (let i = 0; i < 8; i += 1) {
			const y = (group * 8 + i) * tooth;
			if (y >= H) break;
			const tone = i % 2 ? 'madder' : 'cream';
			parts[tone].push(
				poly([
					[0, y],
					[12, y + tooth / 2],
					[0, y + tooth]
				]),
				poly([
					[W, y],
					[W - 12, y + tooth / 2],
					[W, y + tooth]
				])
			);
		}
		const t = timeAt(group * tooth * 8);
		for (const tone of /** @type {const} */ (['cream', 'madder'])) {
			if (parts[tone].length) {
				shapes.push({ d: parts[tone].join(''), tone, paint: 'fill', motion: 'rise', t, len: 0.2 });
			}
		}
	}

	// Inner frame: two warp threads drawn down the whole runner first.
	shapes.push({
		d: `${line([
			[20, 0],
			[20, H]
		])}${line([
			[W - 20, 0],
			[W - 20, H]
		])}`,
		tone: 'cream',
		paint: 'stroke',
		width: 1.2,
		motion: 'draw',
		t: 0,
		len: 0.7
	});

	const left = 24;
	const right = W - 24;
	const field = right - left;
	const cx = W / 2;
	const unit = 240;
	for (let u = 0; u * unit < H; u += 1) {
		const y0 = u * unit;
		const alt = u % 2 === 1;

		// Three stripes: the shuttle passes left, right, left.
		[
			{ y: 0, h: 8, tone: 'madder', motion: 'sweep-left' },
			{ y: 10, h: 4, tone: 'field', motion: 'sweep-right' },
			{ y: 16, h: 8, tone: 'madder', motion: 'sweep-left' }
		].forEach((stripe, i) =>
			shapes.push({
				d: rect(left, y0 + stripe.y, field, stripe.h),
				tone: /** @type {import('./contract.js').RailTone} */ (stripe.tone),
				paint: 'fill',
				motion: /** @type {import('./contract.js').RailMotion} */ (stripe.motion),
				t: timeAt(y0 + i * 6),
				len: 0.22
			})
		);

		// Triangle rows above and below the medallion.
		const teeth = 8;
		const step = field / teeth;
		/** @param {number} top @param {boolean} down */
		const row = (top, down) =>
			Array.from({ length: teeth }, (_, i) => {
				const x = left + i * step;
				return down
					? poly([
							[x, top],
							[x + step, top],
							[x + step / 2, top + 24]
						])
					: poly([
							[x, top + 24],
							[x + step, top + 24],
							[x + step / 2, top]
						]);
			}).join('');
		shapes.push({
			d: row(y0 + 30, true),
			tone: alt ? 'gold' : 'indigo',
			paint: 'fill',
			motion: 'rise',
			t: timeAt(y0 + 30),
			len: 0.2
		});

		// The medallion: stepped diamond, inner stepped diamond, gold heart.
		const cy = y0 + 120;
		shapes.push(
			{
				d: steppedDiamond(cx, cy, 6, 14, 10),
				tone: alt ? 'indigo' : 'madder',
				paint: 'fill',
				motion: 'bloom',
				t: timeAt(y0 + 60),
				len: 0.28
			},
			{
				d: steppedDiamond(cx, cy, 4, 12, 10),
				tone: alt ? 'madder' : 'indigo',
				paint: 'fill',
				motion: 'bloom',
				t: timeAt(y0 + 80),
				len: 0.26
			},
			{
				d: diamond(cx, cy, 14, 18),
				tone: 'gold',
				paint: 'fill',
				motion: 'bloom',
				t: timeAt(y0 + 100),
				len: 0.24
			}
		);

		// Half diamonds on the field edges and four small cream lozenges.
		shapes.push(
			{
				d:
					poly([
						[left, cy - 40],
						[left + 26, cy],
						[left, cy + 40]
					]) +
					poly([
						[right, cy - 40],
						[right - 26, cy],
						[right, cy + 40]
					]),
				tone: 'field',
				paint: 'fill',
				motion: 'fade',
				t: timeAt(y0 + 90),
				len: 0.25
			},
			{
				d: [
					[cx - 70, cy - 48],
					[cx + 70, cy - 48],
					[cx - 70, cy + 48],
					[cx + 70, cy + 48]
				]
					.map(([x, y]) => diamond(x, y, 6, 8))
					.join(''),
				tone: 'cream',
				paint: 'fill',
				motion: 'bloom',
				t: timeAt(y0 + 110),
				len: 0.2
			}
		);

		shapes.push({
			d: row(y0 + 186, false),
			tone: alt ? 'gold' : 'indigo',
			paint: 'fill',
			motion: 'rise',
			t: timeAt(y0 + 186),
			len: 0.2
		});

		// A row of cream knots closing the band.
		shapes.push({
			d: Array.from({ length: 8 }, (_, i) =>
				rect(left + step * i + step / 2 - 3, y0 + 222, 6, 6)
			).join(''),
			tone: 'cream',
			paint: 'fill',
			motion: 'fade',
			t: timeAt(y0 + 222),
			len: 0.16
		});
	}

	return { name: 'kilim', width: W, height: H, duration: 2.6, shapes };
}
