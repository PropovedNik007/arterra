/**
 * Runtime of the Eye of the Helix hero, loaded only by HelixHero.svelte's
 * dynamic import (never with reduced motion), together with three.js and
 * GSAP. Wires the three layers (Pattern 1): scene.js renders, motion.js
 * animates, the component's HTML stays the UI. Returns one teardown that
 * undoes everything it set up.
 *
 * One WebGL context for the whole home page: the canvas lives in the page's
 * universe layer (a sticky, full-viewport layer behind the hero and the tab
 * section), not in the hero. It renders only while that flow is on screen.
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { createScene, loadTexture, restState } from './scene.js';
import { initMotion } from './motion.js';

/**
 * @typedef {object} HelixElements
 * @property {HTMLElement} landing The hero's stage (one window, sticky during the hold): the hold and flash layers live in it.
 * @property {HTMLElement} runway The hero section the stage holds in: its hold scrubs the scene, its end settles it.
 * @property {HTMLElement} name The h1 with `.l-outer > .l-inner` letter spans.
 * @property {HTMLElement} universe Holds the canvas: the sticky full-viewport layer behind the flow.
 * @property {HTMLElement} flow The hero and the tab section: the universe's extent (render only while it is on screen).
 * @property {HTMLElement} ornament The static sign's box; the WebGL sign is framed on it.
 * @property {HTMLElement} photo The static photo's box; the WebGL nebula takes its size and place.
 * @property {HTMLElement} hold
 * @property {SVGCircleElement} holdBar
 * @property {HTMLElement} flash
 */

/** @typedef {'ready' | 'fallback'} HelixStatus */

/**
 * @param {object} options
 * @param {HelixElements} options.els
 * @param {import('#lib/design/ornaments/geometry.js').Toolpath} options.toolpath
 * @param {string} options.textureUrl The space photo.
 * @param {boolean} options.intro Play the arrival.
 * @param {() => boolean} options.isCurrent False once the component has moved on (unmounted, motion reduced).
 * @param {(status: HelixStatus) => void} options.onStatus
 * @returns {Promise<(() => void) | null>} Teardown, or null when nothing was started.
 */
export async function startHelix({ els, toolpath, textureUrl, intro, isCurrent, onStatus }) {
	const texture = await loadTexture(textureUrl);
	if (!isCurrent()) {
		texture.dispose();
		return null;
	}
	const { landing } = els;
	// A fresh canvas per run: a canvas keeps its (lost) context after dispose.
	const canvas = document.createElement('canvas');
	canvas.setAttribute('aria-hidden', 'true');
	els.universe.append(canvas);

	const state = restState();
	const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
	/** @type {import('./scene.js').Drag} */
	const drag = { x: 0, y: 0, tx: 0, ty: 0 };
	/** @type {import('./scene.js').ScrollFeed} */
	const feed = {
		y: window.scrollY,
		range: els.runway.offsetHeight,
		hold: Math.max(0, els.runway.offsetHeight - landing.offsetHeight)
	};
	const small = Math.min(window.innerWidth, window.innerHeight) < 600;

	/** @type {import('./scene.js').HelixScene} */
	let scene;
	try {
		scene = createScene(canvas, {
			state,
			pointer,
			drag,
			feed,
			toolpath,
			nebulaTexture: texture,
			small
		});
	} catch {
		// No WebGL context (blocked, unsupported GPU), or a later step failed
		// (createScene has already freed the context): keep the static hero.
		texture.dispose();
		canvas.remove();
		onStatus('fallback');
		return null;
	}

	/** Every undo step, run in reverse by teardown(), also after a partial start. */
	/** @type {(() => void)[]} */
	const undo = [];
	let tornDown = false;
	function teardown() {
		if (tornDown) return;
		tornDown = true;
		for (const step of undo.reverse()) step();
	}
	// Registered first, so they run last: the scene, then its canvas.
	undo.push(() => canvas.remove());
	undo.push(() => scene.dispose());

	try {
		return setUp();
	} catch {
		teardown();
		onStatus('fallback');
		return null;
	}

	function setUp() {
		// False while the context is lost: the letters and the hold stay still.
		let lost = false;
		/**
		 * The sign's centre on screen, in the hero's px (the HTML layer's
		 * frame; the canvas is the universe's, which stays put while the hero scrolls).
		 * @param {{ x: number, y: number }} target
		 */
		function project(target) {
			scene.project(target);
			const from = els.universe.getBoundingClientRect();
			const to = landing.getBoundingClientRect();
			target.x += from.left - to.left;
			target.y += from.top - to.top;
			return target;
		}
		const motion = initMotion({
			gsap,
			ScrollTrigger,
			state,
			drag,
			project,
			intro,
			enabled: () => !lost,
			els: {
				landing,
				runway: els.runway,
				name: els.name,
				hold: els.hold,
				holdBar: els.holdBar,
				flash: els.flash
			}
		});
		undo.push(() => motion.dispose());

		let runwayHeight = els.runway.offsetHeight;
		/**
		 * The scene's sign and nebula land on the static ornament's and photo's
		 * boxes (same CSS, every breakpoint). The universe and the stage both
		 * start where the flow does and stick to the top of the window, so at
		 * scroll 0 (and all through the hold) canvas px are stage px: boxes are
		 * measured against the stage, whatever the scroll.
		 */
		function measure() {
			const view = els.universe.getBoundingClientRect();
			const box = landing.getBoundingClientRect();
			const sign = els.ornament.getBoundingClientRect();
			const photo = els.photo.getBoundingClientRect();
			// The sign rises over the whole runway, until the tab bar arrives.
			feed.range = els.runway.offsetHeight;
			feed.hold = Math.max(0, feed.range - landing.offsetHeight);
			// The hold came or went (the scene failed or came back, the G-code
			// view): the scrubs' ranges follow it.
			if (feed.range !== runwayHeight) {
				runwayHeight = feed.range;
				ScrollTrigger.refresh();
			}
			scene.resize(
				view.width,
				view.height,
				{
					x: sign.left - box.left + sign.width / 2,
					y: sign.top - box.top + sign.height / 2,
					size: sign.width
				},
				{
					x: photo.left - box.left + photo.width / 2,
					y: photo.top - box.top + photo.height / 2,
					width: photo.width,
					height: photo.height
				}
			);
			motion.refresh();
		}

		// ------------------------------------------------------------ render loop control
		// Render only while the hero or the tab section is on screen, the tab
		// is visible and the context is alive.
		/**
		 * @param {number} time
		 * @param {number} deltaMs
		 */
		const frame = (time, deltaMs) => {
			feed.y = window.scrollY;
			scene.tick(time, deltaMs);
		};
		let running = false;
		let onScreen = true;
		function update() {
			const should = onScreen && !lost && document.visibilityState === 'visible';
			if (should && !running) gsap.ticker.add(frame);
			else if (!should && running) gsap.ticker.remove(frame);
			running = should;
		}
		undo.push(() => gsap.ticker.remove(frame));

		const visibility = new IntersectionObserver((entries) => {
			onScreen = entries.some((entry) => entry.isIntersecting);
			update();
		});
		visibility.observe(els.flow);
		undo.push(() => visibility.disconnect());
		document.addEventListener('visibilitychange', update);
		undo.push(() => document.removeEventListener('visibilitychange', update));

		let resizeFrame = 0;
		const resizer = new ResizeObserver(() => {
			cancelAnimationFrame(resizeFrame);
			resizeFrame = requestAnimationFrame(measure);
		});
		resizer.observe(landing);
		resizer.observe(els.runway);
		resizer.observe(els.universe);
		undo.push(() => {
			resizer.disconnect();
			cancelAnimationFrame(resizeFrame);
		});

		/**
		 * Gentle pointer parallax over the hero and the tab section, mouse and
		 * pen only (on touch a move is a scroll). A press-and-hold drags the
		 * sign itself (motion.js, `drag`); the parallax goes on under it.
		 */
		const onPointer = (/** @type {PointerEvent} */ e) => {
			if (e.pointerType === 'touch') return;
			const box = els.universe.getBoundingClientRect();
			pointer.tx = Math.max(-1, Math.min(1, ((e.clientX - box.left) / box.width) * 2 - 1));
			pointer.ty = Math.max(-1, Math.min(1, -(((e.clientY - box.top) / box.height) * 2 - 1)));
		};
		window.addEventListener('pointermove', onPointer, { passive: true });
		undo.push(() => window.removeEventListener('pointermove', onPointer));

		const onLost = (/** @type {Event} */ event) => {
			// Let the browser restore the context; until then show the static
			// hero, with no hold, flash or flying letters over it.
			event.preventDefault();
			lost = true;
			motion.halt();
			onStatus('fallback');
			update();
		};
		const onRestored = () => {
			lost = false;
			measure();
			update();
			onStatus('ready');
		};
		canvas.addEventListener('webglcontextlost', onLost);
		canvas.addEventListener('webglcontextrestored', onRestored);
		// Runs before scene.dispose() (pushed later, undone earlier):
		// forceContextLoss() fires webglcontextlost.
		undo.push(() => {
			canvas.removeEventListener('webglcontextlost', onLost);
			canvas.removeEventListener('webglcontextrestored', onRestored);
		});

		measure();
		update();
		// Crossfade only once a frame is on the canvas.
		let firstFrame = requestAnimationFrame(() => {
			firstFrame = 0;
			if (isCurrent() && !lost) onStatus('ready');
		});
		undo.push(() => cancelAnimationFrame(firstFrame));

		return teardown;
	}
}
