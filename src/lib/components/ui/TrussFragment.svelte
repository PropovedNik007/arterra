<script>
	import { onMount } from 'svelte';
	import { gcode } from '#lib/design/effects/gcodeState.svelte.js';
	import { truss } from '#lib/design/effects/truss.js';

	/**
	 * The station fragment behind the home tab bar: one truss segment drawn
	 * as a slicer preview (truss.js), half transparent, whose front lower
	 * chord is the bar's track. Static SVG, server-rendered; it paints below
	 * the tab panels (the page's negative layer, above the universe), in
	 * flow just before the bar, so its y = 0 is the bar's natural top.
	 *
	 * Depth: three stacked layers; the deeper two shift a few pixels with the
	 * pointer (a transition on `translate`, set from one rAF-throttled
	 * listener, only while the fragment is on screen). Nothing runs while
	 * idle.
	 *
	 * With `rise`, the station is already out there and the camera flies
	 * past it over the page's --hero-runway timeline: it comes up into the
	 * frame from below and a little to the side, the front face fastest, the
	 * far bays and the solar wings' far parts slower and from a little further
	 * off (scaled down, turned a touch), and every layer eases onto its
	 * face-on resting view before the tabs come in. Transforms only (never a
	 * clip or a drawn line); the bar's track (PrintHeadTabs.svelte) rides
	 * the same keyframes as the front face, so they never part. Under the
	 * same gate as the bar's arrival; everywhere else it is simply there.
	 * Stuck (the bar under the header): it fades almost away. Phones: the
	 * front face and the middle bays. Hidden in print and forced colours.
	 *
	 * @type {{ rise?: boolean, stuck?: boolean | null }}
	 */
	let { rise = false, stuck = null } = $props();

	const DEPTHS = /** @type {const} */ (['back', 'mid', 'front']);
	const view = `${truss.view.x} ${truss.view.y} ${truss.view.width} ${truss.view.height}`;

	/** @type {HTMLDivElement | undefined} */
	let root = $state();
	/** @type {HTMLDivElement | undefined} */
	let stage = $state();

	onMount(() => {
		const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
		const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
		let visible = false;
		let frame = 0;
		let x = 0;
		let y = 0;
		const apply = () => {
			frame = 0;
			root?.style.setProperty('--px', x.toFixed(3));
			root?.style.setProperty('--py', y.toFixed(3));
		};
		/** @param {PointerEvent} event */
		const onMove = (event) => {
			if (!visible || event.pointerType !== 'mouse' || !fine.matches || reduce.matches || gcode.on)
				return;
			x = Math.max(-1, Math.min(1, (event.clientX / window.innerWidth) * 2 - 1));
			y = Math.max(-1, Math.min(1, (event.clientY / window.innerHeight) * 2 - 1));
			if (!frame) frame = requestAnimationFrame(apply);
		};
		const observer = new IntersectionObserver(([entry]) => {
			visible = entry.isIntersecting;
		});
		if (stage) observer.observe(stage);
		window.addEventListener('pointermove', onMove, { passive: true });
		return () => {
			cancelAnimationFrame(frame);
			observer.disconnect();
			window.removeEventListener('pointermove', onMove);
		};
	});
</script>

<div
	class="fragment"
	bind:this={root}
	aria-hidden="true"
	data-rise={rise || undefined}
	data-stuck={stuck === null ? undefined : stuck}
>
	<div class="shell frame">
		<div class="stage" bind:this={stage}>
			{#each DEPTHS as depth (depth)}
				{@const layer = truss.layers[depth]}
				<svg class="layer {depth}" viewBox={view} focusable="false">
					{#if layer.cell}<path class="cell" d={layer.cell} />{/if}
					<g class="per">
						<g class="glow">
							<path d={layer.per} />
							<path class="soft" d={layer.soft} />
						</g>
						<g class="glow orange"><path d={layer.orange} /></g>
						<g class="line">
							<path d={layer.per} />
							<path class="soft" d={layer.soft} />
							<path class="orange" d={layer.orange} />
						</g>
					</g>
					<g class="inf"><path d={layer.inf} /></g>
					<g class="trav"><path d={layer.trav} /></g>
					<g class="seams"><path d={layer.seams} /></g>
				</svg>
			{/each}
		</div>
	</div>
</div>

<style>
	/* In flow just before the bar, zero tall: its top is the bar's natural
	   top. Below the panels, above the universe; clipped sideways so it
	   never widens the page. --track-y must match the bar's track
	   (PrintHeadTabs.svelte). */
	.fragment {
		--frag-rest: 0.28;
		--readout-w: 7.5rem;
		--track-y: 24px;
		position: relative;
		z-index: -1;
		height: 0;
		overflow-x: clip;
		pointer-events: none;
		transition: opacity 500ms ease;
	}
	.fragment[data-stuck='true'] {
		opacity: 0.08;
	}
	/* A size container: the fly-by's cqw (tokens.css) are the shell's. */
	.frame {
		position: relative;
		height: 0;
		container-type: inline-size;
	}
	/* The tab grid's own box (the bar's tabs stop short of the readout on
	   wide screens), 800 units wide; the drawing spans 2000 units from -600,
	   so it starts 75% of the grid to the left and is 250% as wide. Its
	   track line (y = 0, 640 of 840 units down) sits on --track-y. */
	.stage {
		position: absolute;
		top: var(--track-y);
		right: 0;
		left: 0;
		height: 0;
		opacity: var(--frag-rest);
	}
	@media (min-width: 1100px) {
		.stage {
			right: var(--readout-w);
		}
	}
	.layer {
		position: absolute;
		top: 0;
		left: -75%;
		display: block;
		width: 250%;
		height: auto;
		overflow: visible;
		translate: 0 -76.19%;
		/* Fade out at the frame's ends and top, and a short way below the
		   bar, so nothing reaches the panel's text. */
		-webkit-mask-image:
			linear-gradient(transparent, #000 14%, #000 81%, transparent 88%),
			linear-gradient(90deg, transparent, #000 6%, #000 94%, transparent);
		-webkit-mask-composite: source-in;
		mask-image:
			linear-gradient(transparent, #000 14%, #000 81%, transparent 88%),
			linear-gradient(90deg, transparent, #000 6%, #000 94%, transparent);
		mask-composite: intersect;
		fill: none;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	/* Pointer parallax on depth only: the front face stays on the track. */
	.mid,
	.back {
		will-change: transform;
		transition: translate 900ms var(--ease-out);
	}
	.mid {
		translate: calc(var(--px, 0) * 3px) calc(-76.19% + var(--py, 0) * 1.5px);
	}
	.back {
		translate: calc(var(--px, 0) * 7px) calc(-76.19% + var(--py, 0) * 3.5px);
	}

	/* The slicer preview's inks (the hero sign's palette). */
	.glow {
		stroke: var(--accent-coral);
		stroke-width: 3;
		stroke-opacity: 0.2;
	}
	.glow .soft {
		stroke-opacity: 0.6;
	}
	/* The solar wings (orange frames over a tint of cells) read a little
	   stronger than the struts: they are the station's big surfaces,
	   thin-lined. The right wing's near blanket is in the front layer, its
	   far one in the back, with the same tint and line weight. */
	.glow.orange {
		stroke: var(--accent-gold);
		stroke-width: 4;
		stroke-opacity: 0.42;
	}
	.cell {
		fill: color-mix(in srgb, var(--accent-coral) 45%, var(--accent-gold));
		fill-opacity: 0.2;
		stroke: none;
	}
	.line {
		stroke: var(--color-heading);
		stroke-width: 0.8;
	}
	.line .soft {
		stroke-opacity: 0.6;
	}
	.line .orange {
		stroke: color-mix(in srgb, var(--accent-coral) 55%, var(--accent-gold));
		stroke-width: 1.6;
	}
	.inf {
		stroke: var(--color-text);
		stroke-width: 0.55;
		stroke-opacity: 0.5;
	}
	.trav {
		stroke: var(--accent-gold);
		stroke-width: 0.9;
		stroke-dasharray: 5 9;
		stroke-opacity: 0.85;
	}
	.seams {
		fill: var(--accent-gold);
	}

	/* The arrival: the camera flies past the station over the hero runway's
	   end (the same gate as the bar's rise and the page's hold). Each layer
	   starts below the frame and a little to the left and eases onto its
	   rest; the deeper a layer, the less it travels (so it moves slower)
	   and the further off it starts (smaller, turned a touch). Its scale
	   and turn are about the track's middle, below the layer's centre. The
	   front face's keyframes are the bar track's (PrintHeadTabs.svelte,
	   rail-fly): keep them in step. A breath of fade at the very start is
	   the only change in opacity. */
	@supports (animation-timeline: view()) and (timeline-scope: none) {
		@media screen and (scripting: enabled) and (prefers-reduced-motion: no-preference) and (min-height: 34rem) {
			:global(html:not([data-gcode='on'])) .fragment[data-rise] .layer {
				transform-origin: 50% 76.19%;
				animation: frag-fly var(--station-fly-ease) both;
				animation-timeline: --hero-runway;
				animation-range: var(--station-fly-range);
			}
			:global(html:not([data-gcode='on'])) .fragment[data-rise] .mid {
				animation-name: frag-fly-mid;
			}
			:global(html:not([data-gcode='on'])) .fragment[data-rise] .back {
				animation-name: frag-fly-back;
			}
		}
	}
	@keyframes frag-fly {
		0% {
			opacity: 0;
			transform: translate(var(--station-fly-x), var(--station-fly-y));
		}
		6% {
			opacity: 1;
		}
		100% {
			transform: none;
		}
	}
	@keyframes frag-fly-mid {
		0% {
			opacity: 0;
			transform: translate(calc(0.72 * var(--station-fly-x)), calc(0.8 * var(--station-fly-y)))
				scale(0.96);
		}
		6% {
			opacity: 1;
		}
		100% {
			transform: none;
		}
	}
	@keyframes frag-fly-back {
		0% {
			opacity: 0;
			transform: translate(calc(0.5 * var(--station-fly-x)), calc(0.62 * var(--station-fly-y)))
				scale(0.9) rotate(-1.2deg);
		}
		8% {
			opacity: 1;
		}
		100% {
			transform: none;
		}
	}

	/* Phones and small tablets: lighter, the front face and the middle
	   bays only (two static drawings, one composited transform each), so
	   the fly-by still has depth. */
	@media (max-width: 760px) {
		.fragment {
			--frag-rest: 0.24;
			--track-y: 25.6px;
		}
		.back {
			display: none;
		}
	}
	@media (max-width: 620px) {
		.fragment {
			--track-y: 21.2px;
		}
	}
	@media print {
		.fragment {
			display: none;
		}
	}
	@media (forced-colors: active) {
		.fragment {
			display: none;
		}
	}
</style>
