/**
 * Animation layer of the Eye of the Helix hero: GSAP timelines for the intro
 * and the interactions, two ScrollTriggers (scrub) for the hold and the
 * arrival of the tab bar; nothing is pinned (the page's CSS holds the
 * stage, so the sticky tab bar never fights a pin). Loaded
 * lazily with the scene. Every tween and trigger is created inside one
 * gsap.context, so dispose() reverts all of them.
 *
 * One owner per property:
 *   state.*            GSAP only (read by the render loop, scene.js)
 *   drag.tx, drag.ty   the hold (pointer moves, release, the bang's return
 *                      home); drag.x and drag.y are the scene's (sprung)
 *   .l-outer (letter)  hold pull-in (placed every frame from state.charge
 *                      and the dragged sign, pullLetters) and bang burst
 *   .l-inner (letter)  hover fly-away and return (a round trip; inline
 *                      styles are cleared once the letters are home)
 *   hold ring, flash   GSAP (the ring's position is set outside the
 *                      context, on every move, and cleared in dispose())
 *   .hero-inner        CSS hold-out, scroll drift and fade (the page,
 *                      app.css), never GSAP
 *   tab bar rise       CSS (PrintHeadTabs.svelte), never GSAP
 */
import {
	FLASH_SECONDS,
	GRAVITY_ATTACK,
	HOLD_SECONDS,
	bangPower,
	dragOffset,
	easeOutCubic,
	letterPull
} from './helpers.js';

/** @typedef {import('./scene.js').HelixState} HelixState */

/** @param {number} a @param {number} b */
const rand = (a, b) => a + Math.random() * (b - a);

/** Letters that fly off on hover come back on their own after this many seconds. */
const HOVER_RETURN_SECONDS = 2.2;
/** Inline styles GSAP leaves on a letter, cleared once it is back at rest. */
const LETTER_PROPS = 'transform,opacity,filter';

/** How far inside the hero the dragged sign stays, share of its width and height. */
const DRAG_MARGIN = { x: 0.08, y: 0.12 };
/** After a bang the sign stays where it went off this long (s), then springs home. */
const BANG_HOME_DELAY = 0.7;
/** How far the letters lean toward the sign in the hold's first instant, degrees. */
const LETTER_LEAN = 9;
/** How deep a fully pulled letter sinks (px, toward the sign) and how small it gets. */
const LETTER_DEPTH = 420;
const LETTER_SHRINK = 0.92;

/** Press-and-hold never starts on content or controls, only on empty hero space. */
const NO_HOLD = 'a, button, input, textarea, select, label, summary, h1, h2, p, li, [data-no-hold]';

/**
 * @param {object} options
 * @param {typeof import('gsap').gsap} options.gsap
 * @param {typeof import('gsap/ScrollTrigger').ScrollTrigger} options.ScrollTrigger
 * @param {HelixState} options.state
 * @param {import('./scene.js').Drag} options.drag The sign's drag: this module sets its target, the scene springs it.
 * @param {(target: { x: number, y: number }) => { x: number, y: number }} options.project Writes the sign centre on screen, in .landing px.
 * @param {boolean} options.intro Play the arrival (first view of the session).
 * @param {() => boolean} options.enabled False while the scene cannot show (context lost): no hover flight, no hold.
 * @param {object} options.els
 * @param {HTMLElement} options.els.landing The hero's stage.
 * @param {HTMLElement} options.els.runway The section it holds in (taller than the stage by the hold, or the same height without one).
 * @param {HTMLElement} options.els.name
 * @param {HTMLElement} options.els.hold
 * @param {SVGCircleElement} options.els.holdBar
 * @param {HTMLElement} options.els.flash
 */
export function initMotion({ gsap, ScrollTrigger, state, drag, project, intro, enabled, els }) {
	gsap.registerPlugin(ScrollTrigger);
	const { landing, runway, name, hold, holdBar, flash } = els;
	const outers = /** @type {HTMLElement[]} */ ([...name.querySelectorAll('.l-outer')]);
	const inners = /** @type {HTMLElement[]} */ ([...name.querySelectorAll('.l-inner')]);
	/** Sign centre in .landing px. */
	const sing = { x: 0, y: 0 };
	/** Where the sign rests (.landing px, measured at each press): the drag is relative to it. */
	const home = { x: 0, y: 0 };
	/** The name's perspective origin while it is pulled (.landing px), and its perspective (px). */
	const origin = { x: 0, y: 0 };
	let perspective = 900;
	/** Per letter: its rest centre (.landing px) and the spin it takes into the sign. */
	const rests = outers.map(() => ({ x: 0, y: 0, spin: 0 }));
	/** Allocation-free setters for the per-frame pull, built once. */
	const setters = outers.map((el) => ({
		x: gsap.quickSetter(el, 'x', 'px'),
		y: gsap.quickSetter(el, 'y', 'px'),
		z: gsap.quickSetter(el, 'z', 'px'),
		rotation: gsap.quickSetter(el, 'rotation', 'deg'),
		scale: gsap.quickSetter(el, 'scale'),
		opacity: gsap.quickSetter(el, 'opacity')
	}));
	/** True while pullLetters runs on the ticker. */
	let pulling = false;

	/** @type {(() => void)[]} */
	const cleanups = [];
	/**
	 * @param {EventTarget} target
	 * @param {string} type
	 * @param {(event: any) => void} fn
	 * @param {AddEventListenerOptions} [opts]
	 */
	const listen = (target, type, fn, opts) => {
		target.addEventListener(type, fn, opts);
		cleanups.push(() => target.removeEventListener(type, fn, opts));
	};

	let introDone = !intro;
	let holding = false;
	/** @type {number | null} */
	let pressId = null;
	/** @type {gsap.core.Timeline | null} */
	let holdTl = null;
	/** @type {gsap.core.Timeline | null} */
	let bangTl = null;
	/** @type {gsap.core.Animation | null} */
	let hoverTween = null;
	/** idle: letters at rest, no inline styles; out: flying off; back: returning. */
	let flight = /** @type {'idle' | 'out' | 'back'} */ ('idle');
	const circumference = 2 * Math.PI * 34;

	const ctx = gsap.context(() => {
		gsap.set(holdBar, { strokeDasharray: circumference, strokeDashoffset: circumference });

		// ------------------------------------------------------------ intro
		// Only the scene arrives: stars warp in, the nebula brightens, the arms
		// assemble and the toolpath draws. The name is readable throughout.
		if (intro) {
			Object.assign(state, { fly: 1, warp: 1, assemble: 0, draw: 0, ring: 0, nebula: 0 });
			gsap
				.timeline({
					defaults: { ease: 'power3.out' },
					onComplete: () => {
						introDone = true;
					}
				})
				.to(state, { warp: 0, duration: 2.9, ease: 'expo.out' }, 0)
				.to(state, { fly: 0, duration: 3.2, ease: 'expo.out' }, 0)
				.to(state, { nebula: 1, duration: 2.4, ease: 'power2.out' }, 0.5)
				.to(state, { assemble: 1, duration: 2.4, ease: 'power3.out' }, 0.55)
				.to(state, { ring: 1, duration: 1.7, ease: 'power2.inOut' }, 1.0)
				.to(state, { draw: 1, duration: 2.1, ease: 'power1.inOut' }, 1.3);
		}

		// ------------------------------------------------------------ scroll
		// The hold (the runway's extra height, while the stage sticks): the
		// stars rain, the camera pulls back and tilts up, the nebula recedes
		// and dims and the sign recedes until it is gone (scene.js). Without a hold, the same over the stage's
		// own scroll-out. Function-based ends follow the hold on refresh.
		const holdLength = () => Math.max(0, runway.offsetHeight - landing.offsetHeight);
		gsap.to(state, {
			scroll: 1,
			ease: 'none',
			scrollTrigger: {
				trigger: runway,
				start: 'top top',
				end: () => `+=${holdLength() || landing.offsetHeight}`,
				scrub: 1
			}
		});
		// The arrival: as the stage leaves and the tab bar rises in, the rain
		// settles into the still universe, done just before the bar sticks.
		gsap.to(state, {
			settle: 1,
			ease: 'none',
			scrollTrigger: {
				trigger: runway,
				start: () => `top+=${holdLength()} top`,
				end: 'bottom 20%',
				scrub: 1
			}
		});
	}, landing);

	/** Letters fly toward the sign, wherever it sits on screen. */
	function setPerspectiveOrigin() {
		project(sing);
		const box = landing.getBoundingClientRect();
		const r = name.getBoundingClientRect();
		name.style.perspectiveOrigin = `${sing.x - (r.left - box.left)}px ${sing.y - (r.top - box.top)}px`;
		origin.x = sing.x;
		origin.y = sing.y;
	}

	// ---------------------------------------------------------------- hover the name
	// A round trip: the letters peel off, fly into the sign and come back on
	// their own, even while the pointer rests on the name; a new flight needs
	// a new pointerenter. Leaving early brings them back at once.
	function peel() {
		if (!introDone || holding || !enabled() || flight !== 'idle') return;
		flight = 'out';
		setPerspectiveOrigin();
		ctx.add(() => {
			hoverTween?.kill();
			gsap.to(state, { glow: 1.25, duration: 1.2, ease: 'power2.out', overwrite: 'auto' });
			// Peel (tilt off the baseline like a sticker), then fly into the sign; fade late.
			const each = 0.06;
			hoverTween = gsap
				.timeline()
				.to(
					inners,
					{
						keyframes: [
							{ rotationX: -70, z: 90, y: -12, duration: 0.24, ease: 'power2.out' },
							{
								z: () => rand(-5200, -3400),
								x: () => rand(-160, 160),
								y: () => rand(-120, 90),
								rotationX: () => rand(-560, -240),
								rotationY: () => rand(-240, 240),
								rotationZ: () => rand(-110, 110),
								duration: 1.9,
								ease: 'power1.in'
							}
						],
						stagger: { each, from: 'start' },
						overwrite: true
					},
					0
				)
				.to(
					inners,
					{
						opacity: 0,
						filter: 'blur(8px)',
						duration: 0.9,
						ease: 'power1.in',
						stagger: { each, from: 'start' }
					},
					1.2
				)
				.call(() => unpeel(), undefined, HOVER_RETURN_SECONDS);
		});
	}

	function unpeel(keepGlow = false) {
		if (flight === 'idle') return;
		flight = 'back';
		ctx.add(() => {
			hoverTween?.kill();
			if (!keepGlow)
				gsap.to(state, { glow: 1, duration: 1.2, ease: 'power2.out', overwrite: 'auto' });
			hoverTween = gsap.to(inners, {
				z: 0,
				x: 0,
				y: 0,
				rotationX: 0,
				rotationY: 0,
				rotationZ: 0,
				opacity: 1,
				filter: 'blur(0px)',
				duration: 1.25,
				ease: 'expo.out',
				stagger: { each: 0.05, from: 'start' },
				overwrite: true,
				onComplete: settleLetters
			});
		});
	}
	/** Letters home: drop GSAP's inline styles so the text renders as plain text again. */
	function settleLetters() {
		hoverTween = null;
		flight = 'idle';
		gsap.set(inners, { clearProps: LETTER_PROPS });
	}
	listen(name, 'pointerenter', (/** @type {PointerEvent} */ e) => {
		if (e.pointerType !== 'touch') peel();
	});
	listen(name, 'pointerleave', (/** @type {PointerEvent} */ e) => {
		if (e.pointerType !== 'touch' && flight === 'out') unpeel();
	});

	// ---------------------------------------------------------------- press and hold
	// Gravity from the first instant: the scene grips at once and builds with
	// state.charge (scene.js, holdGravity), the letters lean and drift toward
	// the sign and are then pulled in one by one, and the sign follows the
	// pointer on a heavy spring, the whole field with it. Let go early and
	// everything relaxes (springing back a little); a charged release bangs
	// where the sign is, which then springs home.

	/**
	 * The ring follows the pointer, and so does the sign (clamped inside the
	 * hero). The ring is not recorded in the context (it runs on every move);
	 * dispose() clears it.
	 * @param {PointerEvent} e
	 */
	function follow(e) {
		const box = landing.getBoundingClientRect();
		const x = e.clientX - box.left;
		const y = e.clientY - box.top;
		gsap.set(hold, { x, y });
		drag.tx = dragOffset(x, home.x, box.width, box.width * DRAG_MARGIN.x);
		drag.ty = dragOffset(y, home.y, box.height, box.height * DRAG_MARGIN.y);
	}

	/**
	 * Place every letter from the charge and the sign's live position (home
	 * plus the scene's sprung drag), every frame while the hold pulls or
	 * relaxes. Their x and y make up for the name's perspective (its origin
	 * stays where the sign was at the press), so a letter lands on the sign
	 * wherever it has been dragged.
	 */
	function pullLetters() {
		const sx = home.x + drag.x;
		const sy = home.y + drag.y;
		const n = outers.length;
		const charge = state.charge;
		const lean = easeOutCubic(charge / (GRAVITY_ATTACK * 1.6));
		for (let i = 0; i < n; i++) {
			const a = letterPull(charge, n - 1 - i, n);
			const rest = rests[i];
			const set = setters[i];
			const z = -LETTER_DEPTH * a;
			const f = perspective / (perspective - z);
			const tx = rest.x + 0.9 * a * (sx - rest.x);
			const ty = rest.y + 0.9 * a * (sy - rest.y);
			set.x((tx - origin.x) / f + origin.x - rest.x);
			set.y((ty - origin.y) / f + origin.y - rest.y);
			set.z(z);
			set.rotation((sx >= rest.x ? LETTER_LEAN : -LETTER_LEAN) * lean * (1 - a) + rest.spin * a);
			set.scale(1 - LETTER_SHRINK * a);
			set.opacity(1 - 0.75 * a);
		}
	}
	function startPulling() {
		if (pulling) return;
		pulling = true;
		gsap.ticker.add(pullLetters);
	}
	function stopPulling() {
		if (!pulling) return;
		pulling = false;
		gsap.ticker.remove(pullLetters);
	}

	/** @param {PointerEvent} e */
	function startHold(e) {
		// Mouse and pen only: on touch a press is a scroll or a tap.
		if (e.pointerType === 'touch' || e.button !== 0 || !introDone || !enabled()) return;
		if (bangTl?.isActive()) return; // let the big bang settle first
		const target = /** @type {Element | null} */ (e.target);
		if (!target || target.closest(NO_HOLD)) return;
		// Empty space only: no text selection starts from a hold.
		e.preventDefault();
		holding = true;
		pressId = e.pointerId;
		if (flight === 'out') unpeel(true); // letters that flew away come back so they can be pulled in
		const box = landing.getBoundingClientRect();
		if (!pulling) {
			// Letters at rest (a re-press while they relax keeps these).
			setPerspectiveOrigin();
			perspective = parseFloat(getComputedStyle(name).perspective) || 900;
			for (let i = 0; i < outers.length; i++) {
				const r = outers[i].getBoundingClientRect();
				// Rest centre = box centre minus any transform still applied (the bang's return).
				rests[i].x = r.left + r.width / 2 - box.left - Number(gsap.getProperty(outers[i], 'x'));
				rests[i].y = r.top + r.height / 2 - box.top - Number(gsap.getProperty(outers[i], 'y'));
				rests[i].spin = rand(-200, 200);
			}
		} else project(sing);
		// The sign's rest: where it is now, less any drag it is springing back from.
		home.x = sing.x - drag.x;
		home.y = sing.y - drag.y;
		follow(e);
		// A re-press while a hold relaxes picks the charge up where it is.
		const rest = Math.max(0.05, HOLD_SECONDS * (1 - state.charge));
		ctx.add(() => {
			holdTl?.kill();
			holdTl = gsap
				.timeline()
				.fromTo(
					hold,
					{ scale: 0.6, opacity: 0 },
					{ scale: 1, opacity: 1, duration: 0.25, ease: 'back.out(2)' },
					0
				)
				.to(holdBar, { strokeDashoffset: 0, duration: rest, ease: 'none' }, 0)
				.to(state, { charge: 1, duration: rest, ease: 'none' }, 0)
				.to(state, { collapse: 1, duration: rest, ease: 'power2.in' }, 0)
				.to(state, { glow: 1.6, duration: rest, ease: 'power1.in' }, 0);
		});
		startPulling();
	}

	/** @param {PointerEvent} [e] */
	function release(e) {
		if (!holding || (e && pressId !== null && e.pointerId !== pressId)) return;
		holding = false;
		pressId = null;
		const power = bangPower(state.charge);
		ctx.add(() => {
			gsap.to(hold, { opacity: 0, scale: 1.3, duration: 0.3, ease: 'power2.out' });
			if (power === null) {
				// Early release: the sign springs home and everything relaxes
				// (the scene's springs bounce a little past rest), no bang.
				drag.tx = 0;
				drag.ty = 0;
				const back = 0.35 + 0.5 * state.charge;
				holdTl?.kill();
				holdTl = gsap
					.timeline({
						onComplete: () => {
							holdTl = null;
							stopPulling();
							gsap.set(outers, { clearProps: LETTER_PROPS });
						}
					})
					.to(state, { charge: 0, duration: back, ease: 'power2.out' }, 0)
					.to(state, { collapse: 0, duration: back, ease: 'power2.out' }, 0)
					.to(state, { glow: 1, duration: back, ease: 'power2.out' }, 0)
					.to(holdBar, { strokeDashoffset: circumference, duration: back, ease: 'power2.out' }, 0);
				return;
			}
			bang(power);
		});
	}

	/** @param {number} power 0..1 */
	function bang(power) {
		holdTl?.kill();
		holdTl = null;
		stopPulling();
		gsap.set(holdBar, { strokeDashoffset: circumference });
		project(sing);
		flash.style.setProperty('--sx', `${sing.x}px`);
		flash.style.setProperty('--sy', `${sing.y}px`);
		const rise = 0.05;
		const fall = FLASH_SECONDS - rise;
		bangTl = gsap
			.timeline()
			.set(state, { shock: 0, shockAlpha: 0, shake: power })
			// One short, warm flash (never white, never longer than FLASH_SECONDS).
			.to(state, { flash: power, duration: rise, ease: 'none' }, 0)
			.to(state, { flash: 0, duration: fall, ease: 'power2.out' }, rise)
			.fromTo(flash, { opacity: 0 }, { opacity: 0.32 * power, duration: rise, ease: 'none' }, 0)
			.to(flash, { opacity: 0, duration: fall, ease: 'power2.out' }, rise)
			.to(state, { shake: 0, duration: 0.9, ease: 'power2.out' }, 0)
			.to(state, { charge: 0, duration: 0.6, ease: 'expo.out' }, 0)
			.to(state, { collapse: 0, duration: 0.85, ease: 'expo.out' }, 0)
			.to(state, { burst: power, duration: 0.45, ease: 'expo.out' }, 0)
			.to(state, { burst: 0, duration: 2.4, ease: 'power3.inOut' }, 0.45)
			.to(state, { glow: 1, duration: 1.6, ease: 'power2.out' }, 0)
			.set(state, { shockAlpha: power * 0.8 }, 0.06)
			.to(state, { shock: 1, duration: 2.1, ease: 'power2.out' }, 0.06)
			.to(state, { shockAlpha: 0, duration: 1.7, ease: 'power1.in' }, 0.45)
			// The sign went off where it was dragged; now it drifts home.
			.call(
				() => {
					drag.tx = 0;
					drag.ty = 0;
				},
				undefined,
				BANG_HOME_DELAY
			)
			.to(
				outers,
				{
					x: () => rand(-1, 1) * 260 * power,
					y: () => rand(-1, 1) * 200 * power,
					z: () => rand(260, 620) * power,
					rotation: () => rand(-50, 50),
					scale: 1 + 0.5 * power,
					opacity: 1,
					duration: 0.4,
					ease: 'expo.out'
				},
				0
			)
			.to(
				outers,
				{
					x: 0,
					y: 0,
					z: 0,
					rotation: 0,
					scale: 1,
					duration: 1.8,
					ease: 'elastic.out(1, 0.45)',
					stagger: 0.025
				},
				0.4
			)
			.set(outers, { clearProps: LETTER_PROPS });
	}

	/**
	 * The scene is gone (context lost): stop the hold without a bang, end any
	 * flash or flight and put the letters and the ring back at rest.
	 */
	function halt() {
		holding = false;
		pressId = null;
		stopPulling();
		drag.tx = 0;
		drag.ty = 0;
		ctx.add(() => {
			holdTl?.kill();
			holdTl = null;
			bangTl?.kill();
			bangTl = null;
			hoverTween?.kill();
			hoverTween = null;
			flight = 'idle';
			gsap.set(hold, { opacity: 0, scale: 1 });
			gsap.set(holdBar, { strokeDashoffset: circumference });
			gsap.set(flash, { opacity: 0 });
			gsap.set([...outers, ...inners], { clearProps: LETTER_PROPS });
			Object.assign(state, {
				collapse: 0,
				burst: 0,
				flash: 0,
				shake: 0,
				shock: 0,
				shockAlpha: 0,
				glow: 1,
				charge: 0
			});
		});
	}

	listen(landing, 'pointerdown', startHold);
	listen(
		window,
		'pointermove',
		(/** @type {PointerEvent} */ e) => {
			if (holding && e.pointerId === pressId) follow(e);
		},
		{ passive: true }
	);
	listen(window, 'pointerup', release);
	listen(window, 'pointercancel', release);
	listen(window, 'blur', () => release());

	return {
		/** Re-aim the letters after a resize. */
		refresh() {
			if (flight !== 'idle') setPerspectiveOrigin();
		},
		halt,
		dispose() {
			for (const off of cleanups) off();
			stopPulling();
			ctx.revert();
			gsap.set([...outers, ...inners], { clearProps: LETTER_PROPS });
			gsap.set(hold, { clearProps: 'transform,opacity' });
			name.style.perspectiveOrigin = '';
			flash.style.removeProperty('--sx');
			flash.style.removeProperty('--sy');
		}
	};
}
