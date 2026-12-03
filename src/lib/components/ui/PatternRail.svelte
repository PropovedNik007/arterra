<script module>
	/** Same breakpoint as `.has-rail` in tokens.css. */
	const WIDE = '(min-width: 80rem)';
	/** Share of the page's scroll speed the runner moves at. */
	const RATE = 0.4;
	/** Painted attributes per paint kind, for the static tiles. */
	const STROKE_ATTRS = 'fill="none" stroke-linecap="round" stroke-linejoin="round"';

	/**
	 * One tile as a standalone SVG data URL, with each tone resolved to the
	 * colour the live tile computed for it, so the background tiles below the
	 * live one match it exactly.
	 * @param {import('#lib/design/rails/contract.js').Rail} rail
	 * @param {Map<string, string>} colours `tone:paint` → computed colour
	 */
	function tileUrl(rail, colours) {
		const paths = rail.shapes
			.map((shape) => {
				const colour = colours.get(`${shape.tone}:${shape.paint}`) ?? 'currentColor';
				return shape.paint === 'fill'
					? `<path d="${shape.d}" fill="${colour}"/>`
					: `<path d="${shape.d}" ${STROKE_ATTRS} stroke="${colour}" stroke-width="${shape.width ?? 2}"/>`;
			})
			.join('');
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${rail.width} ${rail.height}">${paths}</svg>`;
		return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
	}
</script>

<script>
	import { page } from '$app/state';

	/**
	 * The section's rug runner (`#lib/design/rails`): a half-transparent
	 * pattern down the right edge of the window for the whole page, from 80rem
	 * on pages marked `.has-rail`, where `.shell` centres in the space left
	 * of it (tokens.css).
	 *
	 * Client-only decoration: nothing is prerendered, and below 80rem neither
	 * the markup nor the generators load. The first tile is live SVG that
	 * weaves in once (unless motion is reduced); the tiles below it are the
	 * same drawing as one repeating background image. Fixed to the viewport,
	 * the runner scrolls at a fraction of the page's speed (parallax), wrapping
	 * by whole tiles, and fades out as the footer arrives. On a page with a
	 * `[data-rail-gate]` line (Home: where its tab bar sticks), it stays
	 * hidden until that line reaches the rail's top, then grows down from
	 * the header (a clip, tokens.css --rail-grow); back above the line it
	 * draws up out of sight again, and the next crossing grows it anew.
	 *
	 * Hidden from assistive tech and never a pointer target.
	 *
	 * @type {{ name: import('#lib/design/rails/index.js').RailName }}
	 */
	let { name } = $props();

	let wide = $state(false);
	/** @type {import('#lib/design/rails/contract.js').Rail | undefined} */
	let rail = $state();
	let tiles = $state('');

	/** @type {HTMLDivElement | undefined} */
	let root = $state();
	/** @type {HTMLDivElement | undefined} */
	let strip = $state();
	/** @type {SVGSVGElement | undefined} */
	let live = $state();
	/** On a page with a `[data-rail-gate]` line: whether the page is past it. */
	let gate = $state(/** @type {'open' | 'closed' | undefined} */ (undefined));

	$effect(() => {
		const query = window.matchMedia(WIDE);
		const sync = () => (wide = query.matches);
		sync();
		query.addEventListener('change', sync);
		return () => query.removeEventListener('change', sync);
	});

	// Load the generators only once the runner can be shown.
	$effect(() => {
		if (!wide || rail) return;
		const wanted = name;
		let cancelled = false;
		import('#lib/design/rails/index.js').then(({ getRail }) => {
			if (!cancelled) rail = getRail(wanted);
		});
		return () => {
			cancelled = true;
		};
	});

	// Background tiles: read the live tile's computed colours once it exists.
	$effect(() => {
		if (!rail || !live || tiles) return;
		/** @type {Map<string, string>} */
		const colours = new Map();
		for (const path of live.querySelectorAll('path')) {
			const key = `${path.dataset.tone}:${path.dataset.paint}`;
			if (colours.has(key)) continue;
			const style = getComputedStyle(path);
			colours.set(key, path.dataset.paint === 'fill' ? style.fill : style.stroke);
		}
		tiles = tileUrl(rail, colours);
	});

	// The gate (Home, `[data-rail-gate]`): closed until that line reaches
	// the rail's top (the header's foot, where the home tab bar sticks,
	// with the bar's own 1px tolerance), open from there on down the whole
	// page, so the runner never draws back while the bar scrolls on past
	// the tab section. Geometry, not the bar's stuck state, which ends
	// below its section. Re-read on every navigation (the same rail can
	// serve Home and FAQ); immediately, so Home never paints a full runner
	// at the top before it is closed.
	$effect(() => {
		void page.url.pathname;
		const el = root;
		if (!el) return;
		let line = /** @type {HTMLElement | null} */ (null);
		let frame = 0;
		const update = () => {
			frame = 0;
			line = line?.isConnected ? line : document.querySelector('[data-rail-gate]');
			if (!line) {
				gate = undefined;
				return;
			}
			const past = line.getBoundingClientRect().top <= el.getBoundingClientRect().top + 1;
			gate = past ? 'open' : 'closed';
		};
		const schedule = () => {
			if (!frame) frame = requestAnimationFrame(update);
		};
		update();
		schedule();
		window.addEventListener('scroll', schedule, { passive: true });
		window.addEventListener('resize', schedule);
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener('scroll', schedule);
			window.removeEventListener('resize', schedule);
		};
	});

	// Parallax: move the strip up at RATE of the scroll, wrapping by a tile.
	$effect(() => {
		const el = strip;
		const tile = live;
		if (!el || !tile) return;
		const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
		let frame = 0;
		const update = () => {
			frame = 0;
			const height = tile.getBoundingClientRect().height;
			if (reduce.matches || !height) {
				el.style.translate = '';
				return;
			}
			el.style.translate = `0 ${-((window.scrollY * RATE) % height).toFixed(1)}px`;
		};
		const schedule = () => {
			if (!frame) frame = requestAnimationFrame(update);
		};
		update();
		window.addEventListener('scroll', schedule, { passive: true });
		window.addEventListener('resize', schedule);
		reduce.addEventListener('change', schedule);
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener('scroll', schedule);
			window.removeEventListener('resize', schedule);
			reduce.removeEventListener('change', schedule);
		};
	});
</script>

{#if wide && rail}
	<div
		class="pattern-rail"
		bind:this={root}
		data-rail={rail.name}
		data-gate={gate}
		aria-hidden="true"
	>
		<div class="strip" bind:this={strip} style:--rail-duration="{rail.duration}s">
			<svg
				bind:this={live}
				class="tile"
				viewBox="0 0 {rail.width} {rail.height}"
				preserveAspectRatio="xMidYMin meet"
				focusable="false"
			>
				{#each rail.shapes as shape, index (index)}
					<path
						class="shape"
						d={shape.d}
						data-tone={shape.tone}
						data-paint={shape.paint}
						data-motion={shape.motion}
						pathLength={shape.motion === 'draw' ? 1 : undefined}
						stroke-width={shape.paint === 'stroke' ? (shape.width ?? 2) : undefined}
						style:--t={shape.t}
						style:--len={shape.len ?? 0.3}
					/>
				{/each}
			</svg>
			{#if tiles}<div class="tiles" style:background-image={tiles}></div>{/if}
		</div>
	</div>
{/if}

<style>
	.pattern-rail {
		position: fixed;
		/* Behind everything inside .app (its own stacking context): full-bleed
		   sections and the footer cover it, and it never sits over text. */
		z-index: -1;
		top: var(--header-h);
		bottom: 0;
		/* Flush against the window's right edge, part of the page frame. */
		right: 0;
		width: var(--rail-w);
		overflow: hidden;
		contain: strict;
		pointer-events: none;
		user-select: none;
		/* Soft ends, crisp sides: the runner fades in under the header and out
		   at the bottom of the window. */
		-webkit-mask-image: linear-gradient(180deg, transparent, #000 9%, #000 86%, transparent);
		mask-image: linear-gradient(180deg, transparent, #000 9%, #000 86%, transparent);
		/* Visual weight differs per motif (coverage, saturation), so each rail
		   carries its own strength. None sits under text. */
		--rail-alpha: var(--rail-opacity);
	}
	[data-rail='steps'] {
		--rail-alpha: 0.22;
	}
	[data-rail='hooks'],
	[data-rail='kilim'] {
		--rail-alpha: 0.28;
	}
	[data-rail='braid'] {
		--rail-alpha: 0.34;
	}
	[data-rail='stitch'] {
		--rail-alpha: 0.4;
	}
	[data-rail='strap'] {
		--rail-alpha: 0.42;
	}
	/* Leaves the page as the footer scrolls in, instead of being cut by it. */
	@supports (animation-timeline: view()) {
		.pattern-rail {
			animation: rail-leave linear both;
			animation-timeline: --site-footer;
			/* Already faint by the time the footer's edge meets it. */
			animation-range: entry -16rem entry 25%;
		}
	}
	@keyframes rail-leave {
		to {
			opacity: 0;
		}
	}
	/* Behind a gate (Home): out of sight until the page is past the line,
	   then it grows down from the top edge, like a runner rolled out under
	   the stuck bar; back above the line it draws up, quicker. A clip on
	   the frame (inset in both states, so the change always eases), apart
	   from the footer's opacity and the strip's parallax. Reduced motion:
	   no growing, the runner just shows (and fades) at once. */
	@media (prefers-reduced-motion: no-preference) {
		.pattern-rail[data-gate='closed'] {
			clip-path: inset(0 0 100% 0);
			transition: clip-path var(--rail-retract) var(--rail-retract-ease);
		}
		.pattern-rail[data-gate='open'] {
			clip-path: inset(0 0 0 0);
			transition: clip-path var(--rail-grow) var(--rail-grow-ease);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.pattern-rail[data-gate] .strip {
			transition: opacity var(--duration-base) ease;
		}
		.pattern-rail[data-gate='closed'] .strip {
			opacity: 0;
		}
	}
	@media print {
		.pattern-rail {
			display: none;
		}
	}

	.strip {
		/* One group opacity for every tile, so nothing darkens where tiles or
		   shapes overlap. */
		opacity: var(--rail-alpha);
		will-change: translate;
	}
	.tile {
		display: block;
		width: 100%;
		height: auto;
		aspect-ratio: 1 / 4;
	}
	/* More tiles of the same drawing, as one repeating image: at least three,
	   and always enough to cover a tall window plus one tile of travel. */
	.tiles {
		/* Explicit width, so min-height can only add height: the repeats
		   keep the live tile's exact scale and wrap period. */
		width: 100%;
		aspect-ratio: 1 / 12;
		min-height: 200vh;
		margin-top: -0.5px;
		background-repeat: repeat-y;
		background-size: 100% auto;
	}

	.shape {
		--c: var(--accent);
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	[data-tone='madder'] {
		--c: var(--accent-sport);
	}
	[data-tone='coral'] {
		--c: var(--accent-coral);
	}
	[data-tone='gold'] {
		--c: var(--accent-diy);
	}
	[data-tone='indigo'] {
		--c: color-mix(in srgb, var(--graph-topic) 75%, var(--graph-org));
	}
	[data-tone='field'] {
		--c: var(--graph-field);
	}
	[data-tone='cream'] {
		--c: var(--color-heading);
	}
	[data-tone='umber'] {
		--c: color-mix(in srgb, var(--accent-sport) 38%, var(--color-bg));
	}
	[data-paint='fill'] {
		fill: var(--c);
		stroke: none;
	}
	[data-paint='stroke'] {
		fill: none;
		stroke: var(--c);
	}

	/* Entrance: the live tile weaves in top to bottom, then the tiles below
	   fade in under it. Reduced motion shows the finished runner. */
	@media (prefers-reduced-motion: no-preference) {
		.shape {
			animation-duration: calc(var(--len) * var(--rail-duration));
			animation-delay: calc(var(--t) * var(--rail-duration) + 120ms);
			animation-timing-function: var(--ease-out);
			animation-fill-mode: both;
		}
		.tiles {
			/* Joins as the live tile's last rows finish, so no gap opens between them. */
			animation: rail-fade 700ms var(--ease-out) calc(var(--rail-duration) * 0.82) both;
		}
		[data-motion='draw'] {
			/* Period 3 with an offset just past 1: the whole path starts in the
			   gap, so round caps leave no dot before it draws. */
			stroke-dasharray: 1 2;
			animation-name: rail-draw;
			animation-timing-function: cubic-bezier(0.45, 0, 0.2, 1);
		}
		[data-motion='fade'] {
			animation-name: rail-fade;
		}
		[data-motion='rise'] {
			animation-name: rail-rise;
		}
		:is([data-motion='bloom'], [data-motion='turn']) {
			transform-box: fill-box;
			transform-origin: center;
			animation-name: rail-bloom;
		}
		[data-motion='turn'] {
			animation-name: rail-turn;
		}
		:is([data-motion='sweep-left'], [data-motion='sweep-right']) {
			transform-box: fill-box;
			transform-origin: left center;
			animation-name: rail-sweep;
		}
		[data-motion='sweep-right'] {
			transform-origin: right center;
		}
		[data-motion='unroll'] {
			transform-box: fill-box;
			transform-origin: center top;
			animation-name: rail-unroll;
		}
	}
	@keyframes rail-draw {
		from {
			stroke-dashoffset: 1.001;
		}
		to {
			stroke-dashoffset: 0;
		}
	}
	@keyframes rail-fade {
		from {
			opacity: 0;
		}
	}
	@keyframes rail-rise {
		from {
			opacity: 0;
			transform: translateY(14px);
		}
	}
	@keyframes rail-bloom {
		from {
			opacity: 0;
			transform: scale(0.15);
		}
	}
	@keyframes rail-turn {
		from {
			opacity: 0;
			transform: scale(0.2) rotate(-90deg);
		}
	}
	@keyframes rail-sweep {
		from {
			opacity: 0.2;
			transform: scaleX(0);
		}
	}
	@keyframes rail-unroll {
		from {
			opacity: 0.2;
			transform: scaleY(0);
		}
	}
</style>
