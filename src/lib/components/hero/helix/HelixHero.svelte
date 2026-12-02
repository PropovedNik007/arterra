<script module>
	/** The arrival plays once per visit; later mounts open on the finished scene. */
	const session = { introPlayed: false };
</script>

<script>
	import { untrack } from 'svelte';
	import ToolpathOrnament from '#lib/components/ui/ToolpathOrnament.svelte';
	import heroToolpath from '#lib/design/ornaments/hero.json';
	import spaceUrl from '#lib/images/space.jpg';

	/**
	 * Eye of the Helix: the home hero's background. The server renders the
	 * static space photo and the arevakhach ornament; in the browser three.js
	 * and GSAP load lazily (never with reduced motion) and a WebGL scene takes
	 * over: a warp-speed starfield, the Helix nebula and the eternity sign
	 * built from the ornament's own toolpath, at the same spot. The name stays
	 * readable throughout; its letters move only when hovered (a round trip:
	 * they fly into the sign and come back on their own) and on press-and-hold
	 * (pulled into the sign, then burst back on release).
	 *
	 * The page places the sign with --sign-size, --disc-x and --disc-y; the
	 * photo's Helix eye, the static ornament and the WebGL scene all frame
	 * on that one box.
	 *
	 * `landing` is the hero's stage (one window, sticky during the hold) and
	 * `runway` the section it holds in: the scene scrubs over the runway's
	 * hold, then settles as the stage leaves (motion.js). Without a hold
	 * (the page's CSS decides) the runway is just the stage.
	 *
	 * The canvas is not in the hero: the page passes its universe layer (a
	 * sticky, full-viewport layer behind the hero and the tab section, one
	 * WebGL context for both) and the flow it spans, and reads `status` back
	 * to show the canvas over its static starfield once a frame is ready.
	 * While ready, the page clears the hero's ground and this component
	 * fades its photo and ornament out, so the canvas shows through.
	 *
	 * Layers, in the landing section's stacking context (isolated): the
	 * backdrop (photo and static ornament), the scrim (z-index 1), then the
	 * hero text (z-index 2, the page), then the hold ring and the flash
	 * (z-index 3).
	 *
	 * @type {{
	 *   landing?: HTMLElement,
	 *   runway?: HTMLElement,
	 *   name?: HTMLElement,
	 *   universe?: HTMLElement,
	 *   flow?: HTMLElement,
	 *   status?: 'static' | 'loading' | 'ready' | 'fallback'
	 * }}
	 */
	let { landing, runway, name, universe, flow, status = $bindable('static') } = $props();
	/* static: server render, no JS or reduced motion; loading: fetching
	   three.js; ready: WebGL; fallback: no WebGL or context lost. */

	/** @type {HTMLDivElement | undefined} */
	let photo = $state();
	/** @type {HTMLDivElement | undefined} */
	let ornament = $state();
	/** @type {HTMLDivElement | undefined} */
	let hold = $state();
	/** @type {SVGCircleElement | undefined} */
	let holdBar = $state();
	/** @type {HTMLDivElement | undefined} */
	let flash = $state();

	/** Cheap check before fetching three.js; context creation can still fail, see start(). */
	function webglAvailable() {
		return 'WebGLRenderingContext' in window;
	}

	$effect(() => {
		if (
			!landing ||
			!runway ||
			!name ||
			!universe ||
			!flow ||
			!photo ||
			!ornament ||
			!hold ||
			!holdBar ||
			!flash
		)
			return;
		const els = { landing, runway, name, universe, flow, photo, ornament, hold, holdBar, flash };
		return untrack(() => mount(els));
	});

	/** @param {import('./stage.js').HelixElements} els */
	function mount(els) {
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
		/** Bumped to cancel a start still awaiting its modules. */
		let run = 0;
		/** @type {(() => void) | null} */
		let teardown = null;

		function stop() {
			run += 1;
			teardown?.();
			teardown = null;
		}

		async function start() {
			if (teardown) return;
			if (!webglAvailable()) {
				status = 'fallback';
				return;
			}
			const token = ++run;
			const isCurrent = () => token === run;
			status = 'loading';
			try {
				// three.js, GSAP and ScrollTrigger come only with this chunk.
				const { startHelix } = await import('./stage.js');
				if (!isCurrent()) return;
				// The warp intro runs once per visit, and only from the very top: a
				// reload or back/forward that restores a scroll, even one inside the
				// hold, lands on the finished scene (scrubbed to that scroll).
				const intro = !session.introPlayed && window.scrollY < els.landing.offsetHeight * 0.05;
				const done = await startHelix({
					els,
					toolpath: heroToolpath,
					textureUrl: spaceUrl,
					intro,
					isCurrent,
					onStatus: (next) => {
						if (isCurrent()) status = next;
					}
				});
				if (!done) return;
				// stop() may have run while startHelix was returning.
				if (!isCurrent()) {
					done();
					return;
				}
				session.introPlayed = true;
				teardown = done;
			} catch {
				if (isCurrent()) status = 'fallback';
			}
		}

		const onMotionPreference = () => {
			if (reduced.matches) {
				stop();
				status = 'static';
			} else start();
		};
		reduced.addEventListener('change', onMotionPreference);
		if (!reduced.matches) start();

		return () => {
			reduced.removeEventListener('change', onMotionPreference);
			stop();
		};
	}
</script>

<!-- data-rail-after: the pattern rail (PatternRail.svelte) stays hidden until
     this hero has scrolled away and the tab bar is reached. It fills the
     stage, whose bottom is the runway's once the hold is over, so that is
     the moment the tab bar sticks under the header. -->
<div class="helix" data-status={status} data-rail-after>
	<div class="backdrop">
		<div class="hero-photo" bind:this={photo} aria-hidden="true"></div>
		<div class="hero-ornament" bind:this={ornament}>
			<ToolpathOrnament preset="hero" toolpath={heroToolpath} />
		</div>
	</div>
	<div class="scrim" aria-hidden="true"></div>
	<div class="flash" bind:this={flash} aria-hidden="true"></div>
	<div class="hold" bind:this={hold} aria-hidden="true">
		<svg viewBox="0 0 80 80" width="80" height="80" focusable="false">
			<circle class="hold-track" cx="40" cy="40" r="34" />
			<circle class="hold-bar" bind:this={holdBar} cx="40" cy="40" r="34" />
		</svg>
	</div>
</div>

<style>
	/* Positioned without a z-index, so its layers stack with the hero text
	   (.hero-inner, z-index 2) in the landing section's isolated context. */
	.helix {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}
	/* The static layers. A size container, so the photo can be sized against
	   the hero's height (cqh) as well as its width. */
	.backdrop {
		position: absolute;
		inset: 0;
		z-index: 0;
		overflow: hidden;
		container-type: size;
	}
	/* The space photo, centred on the Helix's eye (at 0.496, 0.502 of the
	   image) and sized so the eye (0.51 of its height) is --eye-scale times
	   the sign's ring (0.902 of --sign-size; 1.2 unless the page says
	   otherwise), unless the hero needs it larger to
	   be covered with a 12% margin for the faded edges: across, always;
	   top to bottom only where the page sets --photo-cover-y to 1 (in one
	   column the copy below the sign sits on the night instead, so the eye
	   still frames the sign). The photo is 1280×896. The WebGL nebula takes
	   this box (stage.js), so both layers show the eye in the same place.
	   Lifted to the scene's brightness. */
	.hero-photo {
		--photo-aspect: 1.4286;
		position: absolute;
		top: var(--disc-y);
		left: var(--disc-x);
		width: max(
			calc(var(--sign-size) * 0.902 * var(--eye-scale, 1.2) / 0.51 * var(--photo-aspect)),
			calc(2.24 * max(var(--disc-x), 100cqw - var(--disc-x))),
			calc(
				var(--photo-cover-y, 1) * 2.24 * var(--photo-aspect) *
					max(var(--disc-y), 100cqh - var(--disc-y))
			)
		);
		aspect-ratio: 1280 / 896;
		translate: -49.6% -50.2%;
		background: url('../../../images/space.jpg') center / 100% 100% no-repeat;
		filter: brightness(1.35);
		/* The same edge fade as the WebGL plane. */
		mask-image:
			linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent),
			linear-gradient(transparent, #000 12%, #000 88%, transparent);
		mask-composite: intersect;
		transition: opacity 900ms ease;
	}
	/* The arevakhach as a printed layer above the photo; the WebGL sign is
	   framed on this same box. */
	.hero-ornament {
		position: absolute;
		top: var(--disc-y);
		left: var(--disc-x);
		width: var(--sign-size);
		height: var(--sign-size);
		translate: -50% -50%;
		transition: opacity 600ms var(--ease-out);
	}
	.hero-ornament :global(.toolpath-ornament) {
		--ornament-z: 0;
		/* The month's ink, lighter and stronger than elsewhere: no text sits
		   on the sign (the copy is beside it, or below it in one column). */
		--ornament-shade: 80%;
		--ornament-opacity: 0.55;
	}
	/* The static photo and sign stay until the WebGL scene is on screen
	   (behind the hero, in the page's universe layer), then fade out over it
	   (a crossfade). If scripts fail, WebGL is unavailable or its context is
	   lost, they simply stay. */
	[data-status='ready'] :is(.hero-photo, .hero-ornament) {
		opacity: 0;
	}
	/* Over the photo and the canvas alike: the night deepens behind the copy
	   (left on wide screens, the bottom in one column; the page sets
	   --scrim). */
	.scrim {
		position: absolute;
		inset: 0;
		z-index: 1;
		background: var(--scrim);
	}
	/* Over the canvas the scene runs on past the hero's bottom edge (the
	   page's universe, behind the tab section), so the night must not stop
	   in a line there: its last --scrim-feather fades out. Where the page
	   holds the stage it fades the whole scrim out with the copy instead
	   (and sets the feather to 0). */
	[data-status='ready'] .scrim {
		-webkit-mask-image: linear-gradient(#000 calc(100% - var(--scrim-feather, 0px)), transparent);
		mask-image: linear-gradient(#000 calc(100% - var(--scrim-feather, 0px)), transparent);
	}
	.flash {
		position: absolute;
		inset: 0;
		z-index: 3;
		opacity: 0;
		mix-blend-mode: screen;
		/* Warm, never white: the brightest stop is a pale peach. */
		background: radial-gradient(
			circle 45vmax at var(--sx, 70%) var(--sy, 50%),
			color-mix(in srgb, var(--accent-coral) 25%, white) 0%,
			color-mix(in srgb, var(--accent-coral) 50%, transparent) 30%,
			transparent 70%
		);
	}
	.hold {
		position: absolute;
		top: 0;
		left: 0;
		z-index: 3;
		width: 80px;
		height: 80px;
		margin: -40px 0 0 -40px;
		opacity: 0;
	}
	.hold svg {
		display: block;
		overflow: visible;
	}
	.hold circle {
		fill: none;
	}
	.hold-track {
		stroke: color-mix(in srgb, var(--hero-fg) 22%, transparent);
		stroke-width: 1.5;
	}
	.hold-bar {
		stroke: var(--hero-accent);
		stroke-width: 3;
		stroke-linecap: round;
		transform: rotate(-90deg);
		transform-origin: 40px 40px;
		filter: drop-shadow(0 0 6px color-mix(in srgb, var(--hero-accent) 80%, transparent));
	}
</style>
