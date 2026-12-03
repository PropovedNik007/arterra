<script>
	import { onDestroy, onMount, tick, untrack } from 'svelte';
	import { gcode } from '#lib/design/effects/gcodeState.svelte.js';
	import TrussFragment from '#lib/components/ui/TrussFragment.svelte';
	import {
		LAYERS,
		beamFrames,
		ghostFrames,
		lean,
		nextTabIndex,
		parseDuration,
		printPath,
		readout,
		scanFrames,
		seededRandom,
		sparkSpray,
		tickFrames
	} from '#lib/design/effects/printHead.js';

	/**
	 * The home page's sticky tab bar as the front-face track of a station
	 * truss (the half-transparent fragment behind it, TrussFragment.svelte):
	 * the tabs are labels hung from its bays, and a direct-drive extruder
	 * toolhead rides the track as the guide. The head is parked in CSS with
	 * its nozzle on the right end of the active tab's printed underline (it
	 * lives in that tab's markup), so it tracks the tab at any width, without
	 * JS, and nothing runs while idle. Hover or keyboard focus eases it toward
	 * a tab, brightens the nozzle and draws a dashed travel move on the track.
	 *
	 * Selecting a tab: the head travels there (eased, with a small overshoot
	 * and settle, a ghost trail, the track ticks lighting under it, its fans
	 * spinning), prints the underline in three passes with a filament strand,
	 * sparks and heat, and, from the moment it arrives, shines a beam down
	 * onto the tab panel it controls: a scan plane rises up the screen and
	 * the panel prints in, layer by layer, under it. All of that is Web
	 * Animations on transform, opacity and clip-path, timed from one motion
	 * (printHead.js), plus CSS for the bead, label ink, fans and heat. Reduced
	 * motion and the G-code view: it simply moves.
	 *
	 * WAI-ARIA tabs with manual activation: arrows and Home/End move focus,
	 * Enter or Space selects (the native button click). Tab leaves the
	 * tablist from the focused tab, to the panel.
	 *
	 * Needs from the page (set on an ancestor): --tab-height (the bar's
	 * height), --space-ground and --space-glass-border (the glass), and a
	 * panel per tab with id panelId(tab), directly below the bar.
	 *
	 * Stuck under the header, the bar gathers its glass and compacts (the head
	 * scales down about its nozzle, the track drops to meet its carriage, the
	 * bar lifts under the header): transforms only, and never mid-print.
	 *
	 * With `rise`, the bar arrives scrubbed by scroll: the page provides a
	 * `--hero-runway` view timeline (timeline-scope on a shared ancestor) on
	 * the section the bar follows, and as that section's end crosses the
	 * window the camera flies past the station (the track with it), the tabs
	 * fade up, and the head slides in from off-screen, parks and wakes (LED,
	 * fan spin-up, nozzle glow). CSS only, and only where scripts run, motion
	 * is welcome, the window is at least 34rem tall and the G-code view is off
	 * (the page's hold has the same gate); everywhere else, and in print, the
	 * bar is simply there.
	 *
	 * @type {{
	 *   tabs: string[],
	 *   active: string,
	 *   tabId: (tab: string) => string,
	 *   panelId: (tab: string) => string,
	 *   onselect: (tab: string, options: { print: boolean }) => void,
	 *   rise?: boolean
	 * }}
	 */
	let { tabs, active, tabId, panelId, onselect, rise = false } = $props();

	/** Shapes the head's drawing uses twice (a part's ground and its infill), in its units. */
	const RIG = {
		feed: 'M0 4.6C0-1-10-2-16 2S-30 10-40 10H-3000',
		plate: 'M-13.5 15H35.5L37.5 17V37L35.5 39H-13.5L-15.5 37V17Z',
		motor: 'M13 3H31L34 6V24L31 27H13L10 24V6Z',
		housing: 'M-10 9H8L10 11V31L8 33H-10L-12 31V11Z',
		duct: 'M14.6 54.4C14 58 12 62 9.9 66.2L7.1 69.3C6.6 69.9 6.9 70.8 7.7 70.9L10.3 71.2C11 71.3 11.6 71 11.9 70.4L14.9 64.6C16.7 61.2 18.6 58.6 21.8 55.4Z',
		/** Seam dots where the perimeters start, as in the hero's toolpath. */
		seams: [
			[-13.5, 39],
			[13, 3],
			[-10, 9],
			[-9.2, 52],
			[7.2, 34.8],
			[-7, 33.5]
		]
			.map(([x, y]) => `M${x - 0.55} ${y}a.55 .55 0 1 0 1.1 0a.55 .55 0 1 0-1.1 0`)
			.join('')
	};

	/** Sparks in the pool, ghosts in the trail, ms each ghost lags. */
	const SPARKS = 24;
	const GHOSTS = [0.42, 0.26, 0.14];
	const GHOST_LAG = 32;
	/** Z-hop during travel (px), how long the lit rail ticks linger (ms). */
	const HOP = 2;
	const TICK_TAIL = 200;
	/** Layers the panel prints in. */
	const PANEL_STEPS = 12;

	/** @type {HTMLDivElement | undefined} */
	let menu = $state();
	/** @type {HTMLDivElement | undefined} */
	let gantry = $state();
	/** @type {HTMLDivElement | undefined} */
	let tablist = $state();
	/** @type {HTMLElement | undefined} */
	let head = $state();
	/** @type {HTMLElement | undefined} */
	let melt = $state();
	/** @type {HTMLElement | undefined} */
	let ticksLit = $state();
	/** @type {HTMLElement | undefined} */
	let fx = $state();
	/** @type {HTMLButtonElement[]} */
	const buttons = $state([]);
	/** @type {HTMLElement[]} */
	const ghosts = $state([]);

	/** The tab whose underline is being printed, while it prints. */
	let printing = $state(/** @type {string | null} */ (null));
	/** The tab the head just left: its bead cools and retracts. */
	let cooling = $state(/** @type {string | null} */ (null));
	/** The tab the head previews (hover or keyboard focus), if any. */
	let preview = $state(/** @type {number | null} */ (null));
	/** The tab under a mouse pointer, kept while a print blocks the preview. */
	let hovered = /** @type {number | null} */ (null);
	/** The tab holding keyboard focus inside the tablist (roving tabindex). */
	let focusIndex = $state(/** @type {number | null} */ (null));
	let status = $state(readout('parked', 0));
	/** Which way the travel preview runs, or 'off'. */
	let travelDir = $state(/** @type {'off' | 'left' | 'right'} */ ('off'));
	/**
	 * Whether the bar is stuck under the header. Its glass shows only then:
	 * mid-page the bar sits bare on the scene, so no band of frosted glass
	 * crosses it. Null until known (and without scripts): glass.
	 */
	let stuck = $state(/** @type {boolean | null} */ (null));
	/**
	 * Whether the bar is compact: it follows `stuck`, but only between
	 * prints, so a print's measured nozzle, beam and sparks never go stale.
	 */
	let compact = $state(false);
	$effect(() => {
		const next = stuck === true;
		if (printing === null) compact = next;
	});
	/** Which ends of a sideways-scrolling tab row hide more tabs. */
	let edges = $state({ start: false, end: false });

	/** @type {Animation[]} */
	let running = [];
	/** The panel print, kept apart: a panel left mid-print finishes on its own. */
	/** @type {Animation | undefined} */
	let panelMotion;
	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let endTimer;
	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let phaseTimer;

	let activeIndex = $derived(Math.max(0, tabs.indexOf(active)));
	let tabStop = $derived(focusIndex ?? activeIndex);
	$effect(() => {
		if (printing === null && preview === null) status = readout('parked', activeIndex);
	});
	// The G-code view shows everything in its finished place, at once: no
	// print, and no lean toward a hovered or focused tab.
	$effect(() => {
		if (!gcode.on) return;
		untrack(() => {
			stopPrint();
			setPreview(null);
		});
	});

	function reducedMotion() {
		return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	}

	/** @param {DOMRect} box */
	function centre(box) {
		return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
	}

	/** @param {number} index */
	function beadBox(index) {
		return buttons[index]?.querySelector('.bead')?.getBoundingClientRect();
	}

	/** The tab that holds visible keyboard focus, if any. */
	function focusedVisibleIndex() {
		const index = buttons.findIndex(
			(button) => button === document.activeElement && button.matches(':focus-visible')
		);
		return index >= 0 ? index : null;
	}

	/**
	 * Lean the head toward tab `index` and draw the travel preview to the
	 * start of its underline, where a print would begin. One measurement per
	 * preview; the easing is CSS transitions.
	 * @param {number | null} index
	 */
	function setPreview(index) {
		if (printing !== null || !menu) return;
		preview = index;
		const style = menu.style;
		if (index === null || index === activeIndex) {
			style.removeProperty('--lean-x');
			style.removeProperty('--lean-r');
			style.setProperty('--lean-y', index === null ? '0px' : '-2px');
			travelDir = 'off';
			status = readout('parked', activeIndex);
			return;
		}
		const bead = beadBox(activeIndex);
		const target = beadBox(index);
		if (!bead || !target) return;
		const rail = gantry?.getBoundingClientRect();
		const park = bead.right;
		const goal = target.left;
		const from = Math.min(park, goal) - (rail?.left ?? 0);
		style.setProperty('--travel-x', `${from.toFixed(1)}px`);
		style.setProperty('--travel-w', `${Math.abs(goal - park).toFixed(1)}px`);
		travelDir = goal >= park ? 'right' : 'left';
		if (!reducedMotion() && !gcode.on) {
			const leaning = lean(goal - park);
			style.setProperty('--lean-x', leaning.x);
			style.setProperty('--lean-y', leaning.y);
			style.setProperty('--lean-r', leaning.rotate);
		}
		status = readout('travel', index);
	}

	/** @param {PointerEvent} event @param {number} index */
	function onPointerEnter(event, index) {
		if (event.pointerType !== 'mouse') return;
		hovered = index;
		setPreview(index);
	}

	/** @param {PointerEvent} event */
	function onPointerLeave(event) {
		if (event.pointerType !== 'mouse') return;
		hovered = null;
		setPreview(focusedVisibleIndex());
	}

	/** @param {FocusEvent} event @param {number} index */
	function onFocus(event, index) {
		focusIndex = index;
		const button = /** @type {HTMLButtonElement} */ (event.currentTarget);
		if (button.matches(':focus-visible')) setPreview(index);
	}

	function onBlur() {
		setPreview(hovered);
	}

	/** Leaving the tablist: the next visit enters on the selected tab. @param {FocusEvent} event */
	function onFocusOut(event) {
		const next = /** @type {Node | null} */ (event.relatedTarget);
		if (!next || !tablist?.contains(next)) focusIndex = null;
	}

	/** Keep the active tab in view when the bar scrolls sideways (phones). */
	function revealActive() {
		const button = buttons[activeIndex];
		if (!tablist || !button || tablist.scrollWidth <= tablist.clientWidth) return;
		const left = button.offsetLeft;
		const right = left + button.offsetWidth;
		if (left < tablist.scrollLeft) tablist.scrollLeft = left;
		else if (right > tablist.scrollLeft + tablist.clientWidth)
			tablist.scrollLeft = right - tablist.clientWidth;
		updateEdges();
	}

	function updateEdges() {
		if (!tablist) return;
		const { scrollLeft, scrollWidth, clientWidth } = tablist;
		const start = scrollLeft > 1;
		const end = scrollLeft + clientWidth < scrollWidth - 1;
		if (start !== edges.start || end !== edges.end) edges = { start, end };
	}

	/** Stop a print where it is: every part jumps to its finished state. */
	function stopPrint(keepPanel = false) {
		for (const animation of running) animation.cancel();
		running = [];
		if (!keepPanel) {
			panelMotion?.cancel();
			panelMotion = undefined;
		}
		clearTimeout(endTimer);
		clearTimeout(phaseTimer);
		printing = null;
		cooling = null;
	}

	function endPrint() {
		stopPrint(true);
		setPreview(hovered ?? focusedVisibleIndex());
	}

	/**
	 * @param {Element | undefined} element
	 * @param {Keyframe[]} keyframes
	 * @param {KeyframeAnimationOptions} options
	 */
	function play(element, keyframes, options) {
		if (!element) return;
		running.push(element.animate(keyframes, options));
	}

	/** @param {string} tab */
	async function select(tab) {
		// The selected tab again (a second click, a double-click): no new
		// print, and one already running carries on.
		if (tab === active) {
			onselect(tab, { print: false });
			return;
		}
		const animate =
			!gcode.on && !reducedMotion() && typeof Element.prototype.animate === 'function';
		const from = animate ? head?.getBoundingClientRect() : undefined;
		const previous = active;
		stopPrint(true);
		setPreview(null);
		onselect(tab, { print: animate });
		await tick();
		revealActive();
		if (!animate || !from) return;
		cooling = previous;
		startPrint(tab, from);
	}

	/**
	 * The print itself, timed from one motion: travel, three passes, and the
	 * panel printing in under the beam from the moment the head arrives.
	 * @param {string} tab
	 * @param {DOMRect} from where the old head was
	 */
	function startPrint(tab, from) {
		const index = activeIndex;
		const bead = beadBox(index);
		if (!head || !menu || !gantry || !bead) return;
		const to = head.getBoundingClientRect();
		const rail = gantry.getBoundingClientRect();
		const bar = menu.getBoundingClientRect();
		const style = getComputedStyle(menu);
		const layer = parseDuration(style.getPropertyValue('--print-layer'));
		const panel = parseDuration(style.getPropertyValue('--print-panel'));
		// The part of the panel on screen once the bar has stuck under the header.
		const band = Math.max(0, window.innerHeight - (parseFloat(style.top) || 0) - bar.height);
		const start = centre(from);
		const rest = centre(to);
		const path = printPath({
			dx: start.x - rest.x,
			dy: start.y - rest.y,
			width: bead.width,
			layer,
			layerHeight: bead.height / LAYERS,
			hop: HOP
		});
		const { travel, pose, direction } = path;
		const tipX = rest.x - rail.left;
		const tipY = to.bottom - rail.top;
		const barGap = bar.bottom - to.bottom;
		const end = travel + panel + 60;

		menu.style.setProperty('--print-travel', `${travel}ms`);
		menu.style.setProperty('--tip-x', `${tipX.toFixed(1)}px`);
		menu.style.setProperty('--tip-y', `${tipY.toFixed(1)}px`);
		menu.style.setProperty('--beam-h', `${(barGap + band).toFixed(1)}px`);
		menu.style.setProperty('--scan-top', `${(bar.bottom - rail.top).toFixed(1)}px`);
		printing = tab;
		status = readout('travel', index);
		phaseTimer = setTimeout(() => (status = readout('print', index)), travel);

		// The head, its ghost trail, the lit rail ticks, the heat bloom.
		play(head, path.keyframes, { duration: path.duration });
		GHOSTS.forEach((peak, order) =>
			play(ghosts[order], ghostFrames(pose, travel, peak), {
				duration: travel,
				delay: (order + 1) * GHOST_LAG
			})
		);
		play(
			ticksLit,
			tickFrames({ pose, travel, tail: TICK_TAIL, restX: tipX, width: rail.width, direction }),
			{ duration: travel + TICK_TAIL }
		);
		play(
			melt,
			[
				{ opacity: 0.3, transform: 'scale(1)' },
				{ opacity: 1, transform: 'scale(2)', offset: 0.16 },
				{ opacity: 0.85, transform: 'scale(1.3)', offset: 0.45 },
				{ opacity: 0.9, transform: 'scale(1.4)', offset: 0.75 },
				{ opacity: 0.3, transform: 'scale(1)' }
			],
			{ duration: LAYERS * layer + 220, delay: travel, easing: 'ease-out' }
		);

		// Sparks where the nozzle touches down and along the passes.
		const sparks = fx ? [...fx.querySelectorAll('.spark')] : [];
		sparkSpray({
			count: sparks.length,
			pose,
			travel,
			layer,
			end,
			random: seededRandom(Math.floor(Math.random() * 2 ** 32))
		}).forEach((spark, order) =>
			play(sparks[order], spark.keyframes, { duration: spark.duration, delay: spark.delay })
		);

		// The beam, the scan plane, and the panel printing in under them.
		const beam = beamFrames({ pose, travel, panel, tipX, width: rail.width, band, barGap });
		play(fx?.querySelector('.beam') ?? undefined, beam.plane, {
			duration: beam.duration,
			delay: travel
		});
		play(fx?.querySelector('.beam-hot') ?? undefined, beam.hot, {
			duration: beam.duration,
			delay: travel
		});
		const scan = scanFrames({ travel, panel, band, spot: beam.spot, width: rail.width });
		play(fx?.querySelector('.scan') ?? undefined, scan.line, { duration: scan.duration });
		play(fx?.querySelector('.scan-hot') ?? undefined, scan.hot, { duration: scan.duration });

		const panelElement = document.getElementById(panelId(tab));
		if (panelMotion?.effect instanceof KeyframeEffect && panelMotion.effect.target === panelElement)
			panelMotion.cancel();
		panelMotion = panelElement?.animate(
			[
				{ clipPath: `inset(${band.toFixed(1)}px -2rem -2rem -2rem)` },
				{ clipPath: 'inset(-2rem -2rem -2rem -2rem)' }
			],
			{
				duration: panel,
				delay: travel,
				easing: `steps(${PANEL_STEPS}, jump-end)`,
				fill: 'backwards'
			}
		);

		endTimer = setTimeout(endPrint, end + 20);
	}

	/**
	 * Arrows wrap, Home/End jump to the ends; focus only (manual activation).
	 * @param {KeyboardEvent} event
	 * @param {number} index
	 */
	function onKeydown(event, index) {
		const next = nextTabIndex(event, index, tabs.length);
		if (next === null) return;
		event.preventDefault();
		buttons[next]?.focus();
	}

	onMount(() => {
		updateEdges();
		const observer = new ResizeObserver(updateEdges);
		if (tablist) observer.observe(tablist);
		// Stuck: the bar's top has reached its sticky offset (the header).
		// The root is the strip of the window above just below that line,
		// so the bar enters it exactly as it sticks (whatever the scroll
		// jump: a key, a tab click) and leaves it as it comes loose.
		/** @type {IntersectionObserver | undefined} */
		let sticky;
		const watchSticky = () => {
			sticky?.disconnect();
			if (!menu) return;
			const offset = parseFloat(getComputedStyle(menu).top) || 0;
			const below = Math.max(0, window.innerHeight - offset - 1);
			sticky = new IntersectionObserver(
				([entry]) => {
					stuck = entry.isIntersecting && entry.boundingClientRect.top <= offset + 1;
				},
				{ rootMargin: `0px 0px ${-below}px 0px`, threshold: 0 }
			);
			sticky.observe(menu);
		};
		watchSticky();
		window.addEventListener('resize', watchSticky);
		return () => {
			observer.disconnect();
			sticky?.disconnect();
			window.removeEventListener('resize', watchSticky);
		};
	});

	onDestroy(() => {
		stopPrint();
	});
</script>

<!-- The extruder toolhead, in its own units (one a px at --head-scale 1):
     the nozzle tip is the bottom centre (0, 76), the carriage rides the
     rail centred on y = 22 (12 units tall, the bar's .truss). A front elevation of a direct-drive head drawn in the
     station's slicer-preview language (TrussFragment.svelte, the hero's
     sign): every part an island with a dark ground, a cream perimeter
     (the svg's warm glow), fine infill on its large faces, detail lines,
     the hot parts in coral and gold, gold dashed travel moves and seam
     dots. The machine is a little transparent (.art); the LED, the
     nozzle's heat, the strand and the tip stay bright above it. Parts: a
     carriage plate on two guide blocks wrapping the rail, a stepper (chamfered body, shaft
     with its flat) driving a dual-gear extruder (tension lever, spring and
     screw), a push-fit coupler and the feed tube, a finned heatsink with
     its fan, the heat break, the heater block (cartridge, thermistor and
     their wires) in a silicone sock, a hex nozzle, a part-cooling blower
     and duct, a drag-chain stub. Parts reach past the box. -->
{#snippet rig()}
	<svg class="rig" viewBox="-20 0 40 76" focusable="false">
		<defs>
			<radialGradient id="ph-hot">
				<stop offset="0" class="hot-core" /><stop offset="0.45" class="hot-mid" /><stop
					offset="1"
					class="hot-edge"
				/>
			</radialGradient>
			<!-- The feed fades along the track behind the head, so a lean
			     never swings a bright line across the bar. -->
			<linearGradient id="ph-feed" gradientUnits="userSpaceOnUse" x1="-24" y1="0" x2="-420" y2="0">
				<stop offset="0" class="feed-near" /><stop offset="1" class="feed-far" />
			</linearGradient>
			<linearGradient
				id="ph-feed-filament"
				gradientUnits="userSpaceOnUse"
				x1="-24"
				y1="0"
				x2="-420"
				y2="0"
			>
				<stop offset="0" class="filament-near" /><stop offset="1" class="filament-far" />
			</linearGradient>
			<pattern
				id="ph-infill"
				width="1.7"
				height="1.7"
				patternUnits="userSpaceOnUse"
				patternTransform="rotate(45)"><path class="infill-line" d="M.85 0V1.7" /></pattern
			>
			<pattern
				id="ph-infill-b"
				width="1.7"
				height="1.7"
				patternUnits="userSpaceOnUse"
				patternTransform="rotate(-45)"><path class="infill-line" d="M.85 0V1.7" /></pattern
			>
		</defs>
		<g class="art">
			<!-- Filament feed: the tube from the coupler, along the track, the
			     filament inside as a travel move. -->
			<path class="tube" d={RIG.feed} />
			<path class="filament" d={RIG.feed} />
			<path class="filament-run" d="M-400 10H-40C-30 10-22 7-16 2S0-1 0 4.6" />
			<!-- Drag-chain stub, the motor's cable through it. -->
			<g class="chain">
				<path class="wire" d="M27.5 1C27.5-1.5 29.5-1.6 31.5-1.6H49" />
				{#each [31, 35.4, 39.8, 44.2] as x (x)}
					<rect class="body" {x} y="-3.4" width="4.8" height="3.6" rx="1.1" />
				{/each}
				<path
					class="pin"
					d="M35.6-1.6h.01M40-1.6h.01M44.4-1.6h.01M33.4-1.6h.01M37.8-1.6h.01M42.2-1.6h.01M46.6-1.6h.01"
				/>
			</g>
			<!-- Guide carriages on the rail, behind the plate, one at each end
			     (local +x points outward): each block wraps the rail (y 16 to
			     28, the bar's .truss) with a lip above and below it, the rail's
			     edges and slot running through it as hidden lines; an end seal
			     and a grease nipple on its outer face, four cap screws. -->
			{#each [[-15, -1], [38, 1]] as [x, side] (x)}
				<g transform="translate({x} 0) scale({side} 1)">
					<path class="body" d="M4.4 14.2H5.8V29.8H4.4Z" />
					<path class="body" d="M5.8 24.8H7.2V26.4H5.8Z" />
					<circle class="body" cx="7.9" cy="25.6" r="0.75" />
					<path class="body" d="M-4.4 13.4-3.6 12.6H3.6L4.4 13.4V30.6L3.6 31.4H-3.6L-4.4 30.6Z" />
					<path class="hatch b" d="M-3.2 13.8H3.2V15.4H-3.2ZM-3.2 28.6H3.2V30.2H-3.2Z" />
					<path class="hidden" d="M-4.4 16H4.4M-4.4 28H4.4M-4.4 20.2H4.4M-4.4 23.8H4.4" />
					<path class="detail" d="M-4.4 15.6H4.4M-4.4 28.4H4.4" />
					<path class="pin" d="M-2 14.3h.01M2 14.3h.01M-2 29.7h.01M2 29.7h.01" />
				</g>
			{/each}
			<!-- Carriage plate. -->
			<path class="body" d={RIG.plate} />
			<path class="hatch" d={RIG.plate} />
			<path class="detail" d="M-12.6 16.4H34.6L36.1 17.9V36.1L34.6 37.6H-12.6L-14.1 36.1V17.9Z" />
			<path class="pin" d="M-12.4 36.4h.01M34.4 36.4h.01M34.4 30.4h.01M-12.4 17.8h.01" />
			<!-- Stepper motor: chamfered body, its face, the shaft with its
			     flat, the four screws, the connector. -->
			<g class="motor">
				<path class="body" d={RIG.motor} />
				<path class="hatch b" d={RIG.motor} />
				<path class="detail" d="M14.4 5.4H29.6L31.6 7.4V22.6L29.6 24.6H14.4L12.4 22.6V7.4Z" />
				<path class="detail faint" d="M10 9.6H34M10 20.4H34" />
				<circle class="body" cx="22" cy="15" r="5" />
				<circle class="detail" cx="22" cy="15" r="3.6" />
				<circle class="body" cx="22" cy="15" r="1.7" />
				<path class="detail" d="M20.6 14.1H23.4" />
				{#each [[13.6, 6.6], [30.4, 6.6], [13.6, 23.4], [30.4, 23.4]] as [cx, cy] (`${cx} ${cy}`)}
					<circle class="body" {cx} {cy} r="1.15" />
					<path class="detail" d="M{cx - 0.6} {cy}H{cx + 0.6}M{cx} {cy - 0.6}V{cy + 0.6}" />
				{/each}
				<path class="body" d="M24.5 3V1.3L25 .8H30L30.5 1.3V3Z" />
				<path class="detail" d="M26 1.4V2.4M27.5 1.4V2.4M29 1.4V2.4" />
			</g>
			<!-- Dual-gear extruder: housing, the gears in their window around
			     the filament, the idler's pivot, the tension lever, its
			     spring and screw. -->
			<g class="extruder">
				<path class="body" d={RIG.housing} />
				<path class="hatch" d={RIG.housing} />
				<path class="detail" d="M-9.4 10.4H7.4L8.6 11.6V30.4L7.4 31.6H-9.4L-10.6 30.4V11.6Z" />
				<rect class="body" x="-5.6" y="14" width="11.2" height="14" rx="1.6" />
				<circle class="gear" cx="-2.7" cy="21" r="2.5" />
				<circle class="gear" cx="2.7" cy="21" r="2.5" />
				<circle class="detail" cx="-2.7" cy="21" r="0.8" />
				<circle class="detail" cx="2.7" cy="21" r="0.8" />
				<path class="strand-in" d="M0 9V33" />
				<circle class="body" cx="6.4" cy="12.4" r="1.4" />
				<circle class="body" cx="-6.4" cy="29.4" r="1.2" />
				<path class="pin" d="M-8.6 12.2h.01M5.8 29.8h.01" />
				<path class="body" d="M-12.4 31.2L-10 31.2L-14.2 14.2L-16.6 14.8Z" />
				<path class="detail" d="M-12.2 29.6-15.4 16.2" />
				<circle class="body" cx="-11.3" cy="30.2" r="1" />
				<path class="detail" d="M-19.8 16.2l.7-1.3.8 2.6.8-2.6.8 2.6.8-2.6.7 1.3" />
				<rect class="body" x="-23" y="13.6" width="3.2" height="5.2" rx="0.8" />
				<path class="detail faint" d="M-22.2 14.2V18.2M-21.4 14.2V18.2M-20.6 14.2V18.2" />
			</g>
			<!-- Push-fit coupler: hex nut and collet. -->
			<path class="body" d="M-3.6 10.6V7.6L-2.8 6.6H2.8L3.6 7.6V10.6Z" />
			<path class="detail" d="M-1.2 6.6V10.6M1.2 6.6V10.6" />
			<rect class="body" x="-2.4" y="4.4" width="4.8" height="2.4" rx="0.5" />
			<!-- Finned heatsink and the heat break. -->
			<rect class="body" x="-2.4" y="33" width="4.8" height="13.4" />
			<g class="fins">
				{#each [33.5, 35.6, 37.7, 39.8, 41.9, 44] as y (y)}
					<rect class="body" x="-7" {y} width="14" height="1.4" rx="0.35" />
				{/each}
			</g>
			<path class="body" d="M-1.5 45.6H1.5V50H-1.5Z" />
			<path class="detail" d="M-1.5 47.2H1.5M-1.5 48.4H1.5" />
			<!-- Hotend fan (axial), blowing across the fins: frame, mounting
			     holes, grille, blades. -->
			<g class="fan">
				<path class="body" d="M8.6 33.4H18.8L20.2 34.8V45L18.8 46.4H8.6L7.2 45V34.8Z" />
				<circle class="body" cx="13.7" cy="39.9" r="5.5" />
				<g transform="translate(13.7 39.9)">
					<g class="blades">
						{#each [0, 72, 144, 216, 288] as turn (turn)}
							<path
								transform="rotate({turn})"
								d="M.8-1.5C2.6-2.9 4.6-2.6 5-1.1 3.6-1.3 2.2-.6 1.6.5Z"
							/>
						{/each}
					</g>
					<circle class="body" r="1.6" />
				</g>
				<circle class="detail faint" cx="13.7" cy="39.9" r="3.7" />
				<path class="detail faint" d="M13.7 34.4V45.4M8.2 39.9H19.2" />
				<path class="pin" d="M8.7 34.9h.01M18.7 34.9h.01M8.7 44.9h.01M18.7 44.9h.01" />
			</g>
			<!-- Heater and thermistor wiring. -->
			<path
				class="hot wire"
				d="M12.4 53.2C14.2 53.2 15 50.4 15.6 46.8M12.4 55C14.8 55 15.8 51 16.6 46.8"
			/>
			<path class="hot wire" d="M11.4 57.6C13.6 57.6 15.6 54 17.6 47.2" />
			<!-- Part-cooling blower and its duct, aimed at the nozzle. -->
			<g class="blower">
				<path class="body" d={RIG.duct} />
				<path class="hatch b" d={RIG.duct} />
				<path class="detail" d="M18 55.6C15.6 59.4 13.2 64 10.4 68.6" />
				<circle class="body" cx="19" cy="52" r="4.6" />
				<circle class="detail" cx="19" cy="52" r="2.5" />
				<g transform="translate(19 52)">
					<path
						class="impeller"
						d="M0-1V-2.1M.87-.5 1.82-1.05M.87.5 1.82 1.05M0 1V2.1M-.87.5-1.82 1.05M-.87-.5-1.82-1.05"
					/>
				</g>
			</g>
			<!-- The heater block in its silicone sock (the block, its
			     cartridge bore and set screw as hidden lines), the cartridge
			     and the thermistor. -->
			<rect class="hot body" x="8.6" y="52" width="3.8" height="3.6" rx="0.6" />
			<rect class="hot body" x="8.6" y="57" width="2.8" height="2" rx="0.5" />
			<rect class="hot body" x="-9.2" y="49.4" width="18.4" height="13.2" rx="2.6" />
			<rect class="hot hatch" x="-8.2" y="50.4" width="16.4" height="11.2" rx="1.8" />
			<rect class="hot hidden" x="-6.6" y="51.4" width="13.2" height="9.2" rx="0.6" />
			<circle class="hot hidden" cx="3.4" cy="53.8" r="1.7" />
			<path class="hot detail" d="M-7.6 52.4V59.6M7.6 52.4V59.6" />
			<!-- The hex nozzle. -->
			<path class="brass body" d="M-4.2 62.4H4.2V66.4H-4.2Z" />
			<path class="brass detail" d="M-1.5 62.4V66.4M1.5 62.4V66.4" />
			<path class="brass body" d="M-3.2 66.4H3.2L1.05 75.2H-1.05Z" />
			<!-- Travel moves between the islands, and their seams. -->
			<path class="trav" d="M3.6 6.4C9 1 18 -.6 24.5 1.4M-19.8 14.2C-22 10-16 7.4-10 9" />
			<path class="seam" d={RIG.seams} />
		</g>
		<!-- Status LED: ion blue idle, gold while printing. -->
		<g class="led led-idle"
			><circle class="halo" cx="-8.4" cy="30.2" r="2.6" /><circle cx="-8.4" cy="30.2" r="0.95" /></g
		>
		<g class="led led-hot"
			><circle class="halo" cx="-8.4" cy="30.2" r="2.6" /><circle cx="-8.4" cy="30.2" r="0.95" /></g
		>
		<!-- The hot end: glow, heat shimmer, the strand to the bead, the tip. -->
		<circle class="tip-glow" cx="0" cy="75.6" r="5" />
		<path
			class="shimmer"
			d="M-5.6 73C-4.6 71.4-6.6 69.6-5.6 68S-4.6 65-5.6 63.4M5.6 73C6.6 71.4 4.6 69.6 5.6 68S6.6 65 5.6 63.4"
		/>
		<path class="strand" d="M0 75.4V80" />
		<rect class="tip" x="-0.95" y="75" width="1.9" height="1" rx="0.3" />
	</svg>
{/snippet}

<!-- The ghosts' silhouette (the same box and units as the rig). -->
{#snippet silhouette()}
	<svg viewBox="-20 0 40 76" focusable="false"
		><path
			d="M-19.4 12.6H-10.6V31.4H-19.4ZM33.6 12.6H42.4V31.4H33.6ZM-13.5 15H35.5L37.5 17V37L35.5 39H-13.5L-15.5 37V17ZM13 3H31L34 6V24L31 27H13L10 24V6ZM-10 9H8L10 11V31L8 33H-10L-12 31V11ZM-7 33H20.2V46.4H-7ZM-1.5 46H1.5V50H-1.5ZM-9.2 49.4H9.2V62.6H-9.2ZM-4.2 62.4H4.2V66.4H3.2L1.05 75.2H-1.05L-3.2 66.4H-4.2ZM14.4 52A4.6 4.6 0 1 0 23.6 52 4.6 4.6 0 1 0 14.4 52ZM14.6 54.4 21.8 55.4 11.9 71.2 7.1 69.3Z"
		/></svg
	>
{/snippet}

<TrussFragment {rise} {stuck} />
<div
	class="tab-menu"
	bind:this={menu}
	data-travel={travelDir}
	data-rise={rise || undefined}
	data-stuck={stuck === null ? undefined : stuck}
	data-compact={compact || undefined}
>
	<div class="shell gantry" bind:this={gantry}>
		<!-- The rail: an aluminium guide extrusion (top face, chamfers, the
		     slot the travel preview runs in, cap screws at the truss nodes),
		     tied up to the truss by a bracket at each node, end stops at both
		     ends. -->
		<span class="truss" aria-hidden="true"
			>{#each { length: 8 }, order (order)}<svg
					class="mount"
					style:--node={order + 1}
					viewBox="-10 -9 20 10"
					focusable="false"
					><path class="body" d="M-3 -9H3L7.6 -1.6H-7.6Z" /><path
						class="detail faint"
						d="M0 -9V-1.6M-1.8 -6.2H1.8"
					/><path class="body" d="M-9 -1.6H9V1H-9Z" /><path
						class="pin"
						d="M-6 -.3h.01M6 -.3h.01"
					/></svg
				>{/each}<span class="cap"></span><span class="cap end"></span></span
		>
		<span class="ticks-lit" aria-hidden="true" bind:this={ticksLit}></span>
		<span class="toolpath" aria-hidden="true"></span>
		<span class="travel" aria-hidden="true"><span class="travel-dash"></span></span>
		<span class="readout" aria-hidden="true">{status}</span>
		<div
			class="tabs"
			role="tablist"
			aria-label="Portfolio sections"
			bind:this={tablist}
			style:--tab-count={tabs.length}
			data-edge-start={edges.start || undefined}
			data-edge-end={edges.end || undefined}
			onscroll={updateEdges}
			onfocusout={onFocusOut}
		>
			{#each tabs as tab, index (tab)}
				<button
					bind:this={buttons[index]}
					id={tabId(tab)}
					type="button"
					role="tab"
					class="tab"
					class:printing={printing === tab}
					class:cooling={cooling === tab}
					aria-selected={active === tab}
					aria-controls={panelId(tab)}
					tabindex={tabStop === index ? 0 : -1}
					onclick={() => select(tab)}
					onkeydown={(event) => onKeydown(event, index)}
					onpointerenter={(event) => onPointerEnter(event, index)}
					onpointerleave={onPointerLeave}
					onfocus={(event) => onFocus(event, index)}
					onblur={onBlur}
				>
					<span class="hanger" aria-hidden="true"></span>
					<span class="tab-tool" aria-hidden="true">T{index}</span>
					<span class="tab-label" data-ink={tab}
						>{tab}<span class="bead" aria-hidden="true"
							><span class="layer"></span><span class="layer"></span><span class="layer"
							></span>{#if active === tab}{#each { length: GHOSTS.length }, order (order)}<span
										class="ghost"
										bind:this={ghosts[order]}>{@render silhouette()}</span
									>{/each}<span class="head" bind:this={head}
									>{@render rig()}<span class="melt" bind:this={melt}></span></span
								>{/if}</span
						></span
					>
				</button>
			{/each}
		</div>
		<!-- The light of a print, below the bar and over the panel: the beam
		     from the nozzle, its hot fan, the scan plane, the sparks. Empty
		     and invisible unless a print is running. -->
		<div class="fx" aria-hidden="true" bind:this={fx}>
			<span class="beam"></span>
			<span class="beam-hot"></span>
			<span class="scan"><span class="scan-hot"></span></span>
			<span class="sparks"
				>{#each { length: SPARKS }, order (order)}<i class="spark"></i>{/each}</span
			>
		</div>
	</div>
</div>

<style>
	/* --compact eases between 1 (at rest) and the stuck bar's head scale. */
	@property --compact {
		syntax: '<number>';
		inherits: true;
		initial-value: 1;
	}

	/* Geometry of the gantry inside the bar (--tab-height, set by the page).
	   The head's SVG is 40 × 76 units, one unit a px at --head-scale 1: its
	   carriage rides the track 22 units down and its nozzle tip is the
	   bottom centre, so the bead sits --head-h below the head's top, and the
	   label line hangs just above the bead, below the track. The fragment
	   behind (TrussFragment.svelte) puts its track line on the same
	   --track-y. */
	.tab-menu {
		--head-scale: 1;
		--head-top: 2px;
		--label-h: 1.5rem;
		--head-w: calc(40px * var(--head-scale));
		--head-h: calc(76px * var(--head-scale));
		--head-carriage: calc(22px * var(--head-scale));
		--track-y: calc(var(--head-top) + var(--head-carriage));
		/* The rail: 12 units of the head's drawing, centred on its carriage
		   line, compacting with it; the tick scale under it (none compact)
		   and where the tab grid ends short of the gantry (the readout). */
		--rail-s: calc(var(--head-scale) * var(--compact));
		--rail-h: calc(12px * var(--rail-s));
		--tick-h: 3px;
		--grid-end: 0px;
		--bead-y: calc(var(--head-top) + var(--head-h));
		--label-y: calc(var(--bead-y) - var(--label-h) - 2px);
		--layer-h: 0.16rem;
		/* The bead runs on past the label to the parked nozzle, clear of the
		   label's last letter and its focus ring. */
		--bead-reach: 1.25rem;
		/* Compact (stuck, between prints): the head scales about its nozzle
		   to --compact, the track drops to meet its carriage, and the bar
		   lifts under the header by what the head gave up. */
		--compact-scale: 0.7;
		--drop: calc((var(--head-h) - var(--head-carriage)) * (1 - var(--compact)));
		--lift: calc(var(--head-h) * (1 - var(--compact)) - 2px);
		--print-travel: 400ms;
		--travel-dash: 11px;
		--ink-bleed: 0.3em;
		--readout-w: 7.5rem;
		/* The head's drawing (the rig snippet): its line weight, the dark
		   ground inside each part, and how see-through the machine is (its
		   heat, LED and tip stay bright). */
		--rig-line: 0.6;
		--rig-ground: color-mix(in srgb, var(--space-ground) 78%, transparent);
		--rig-opacity: 0.8;
		position: sticky;
		top: var(--header-h);
		z-index: 40;
		height: var(--tab-height);
		/* Sparks flying off an edge tab, and the feed tube, must not widen
		   the page; the beam still hangs below (only the x axis clips). */
		overflow-x: clip;
		/* Glass over space: the night, frosted (the only blur over the
		   moving canvas, on a thin bar). */
		border-bottom: 1px solid var(--space-glass-border);
		background: color-mix(in srgb, var(--space-ground) 86%, transparent);
		box-shadow: 0 1rem 2.8rem rgb(0 0 0 / 0.3);
		-webkit-backdrop-filter: blur(18px) saturate(140%);
		backdrop-filter: blur(18px) saturate(140%);
	}
	.tab-menu[data-compact] {
		--compact: var(--compact-scale);
		--tick-h: 0px;
		translate: 0 calc(-1 * var(--lift));
	}
	/* Mid-page (scripts know it is not stuck) the bar is bare: the scene
	   and the truss run on through it, with no frosted band or edge; the
	   glass gathers as it sticks under the header. */
	.tab-menu[data-stuck='false'] {
		border-bottom-color: transparent;
		background-color: transparent;
		box-shadow: 0 1rem 2.8rem rgb(0 0 0 / 0);
		-webkit-backdrop-filter: blur(0) saturate(100%);
		backdrop-filter: blur(0) saturate(100%);
	}
	@media (prefers-reduced-motion: no-preference) {
		.tab-menu {
			transition:
				--compact 360ms var(--ease-out),
				translate 360ms var(--ease-out),
				border-bottom-color 300ms ease,
				background-color 300ms ease,
				box-shadow 300ms ease,
				-webkit-backdrop-filter 300ms ease,
				backdrop-filter 300ms ease;
		}
	}
	/* A size container: the station fly-by's cqw (tokens.css) are the
	   shell's, as in the fragment behind (TrussFragment.svelte). */
	.gantry {
		position: relative;
		height: 100%;
		container-type: inline-size;
	}

	/* The track: the truss's front lower chord, an aluminium guide rail
	   the head's carriages wrap (the rig's blocks, 12 units tall about its
	   carriage line, so the rail scales with the head and compacts with
	   it): a bright top face over a chamfer, the dark slot down its middle
	   (the travel preview runs in it), a lower chamfer and edge, a cap
	   screw at every truss node, a tick scale below, a bracket up to the
	   truss at each node and an end stop at each end. The lit ticks and
	   the faint toolpath the beads are printed on fade out at the ends. */
	.truss,
	.ticks-lit,
	.toolpath {
		position: absolute;
		right: 0;
		left: 0;
		pointer-events: none;
	}
	.ticks-lit,
	.toolpath {
		-webkit-mask-image: linear-gradient(90deg, transparent, #000 6%, #000 94%, transparent);
		mask-image: linear-gradient(90deg, transparent, #000 6%, #000 94%, transparent);
	}
	.truss,
	.ticks-lit {
		top: calc(var(--track-y) - 0.5 * var(--rail-h));
		translate: 0 var(--drop);
	}
	.truss {
		/* The truss nodes along the rail: two per tab, across the tab grid
		   (which stops short of the readout on wide screens). */
		--rail-pitch: calc((100cqw - var(--grid-end)) / 8);
		--rail-line: color-mix(in srgb, var(--color-heading) 72%, var(--color-steel));
		--rail-dark: color-mix(in srgb, var(--space-ground) 88%, black);
		height: var(--rail-h);
		border-radius: 1.5px;
		background:
			/* top face, catching the light */
			linear-gradient(var(--rail-line), var(--rail-line)) 0 0 / 100% 1.5px no-repeat,
			/* upper chamfer */
			linear-gradient(color-mix(in srgb, var(--color-steel) 55%, transparent), transparent) 0
				1.5px / 100% 24% no-repeat,
			/* the slot: a dark channel between two lips */
			linear-gradient(
					color-mix(in srgb, var(--color-heading) 40%, transparent) 0 1px,
					var(--rail-dark) 1px calc(100% - 1px),
					color-mix(in srgb, var(--color-steel) 50%, transparent) calc(100% - 1px)
				)
				0 50% / 100% 34% no-repeat,
			/* lower chamfer and edge */ linear-gradient(transparent, rgb(0 0 0 / 0.35)) 0 100% / 100% 24%
				no-repeat,
			linear-gradient(
					color-mix(in srgb, var(--color-steel) 45%, transparent),
					color-mix(in srgb, var(--color-steel) 45%, transparent)
				)
				0 100% / 100% 1px no-repeat,
			/* the body: anodised steel over the night, a touch see-through */
			linear-gradient(
					color-mix(
						in srgb,
						color-mix(in srgb, var(--color-steel) 40%, var(--space-ground)) 90%,
						transparent
					),
					color-mix(
						in srgb,
						color-mix(in srgb, var(--color-steel) 20%, var(--space-ground)) 90%,
						transparent
					)
				);
		box-shadow: 0 0 10px color-mix(in srgb, var(--accent-coral) 16%, transparent);
	}
	/* Cap screws in the slot, one at each truss node. */
	.truss::before {
		content: '';
		position: absolute;
		inset: 0;
		background: radial-gradient(
				circle closest-side,
				var(--rail-dark) 0 26%,
				color-mix(in srgb, var(--color-heading) 70%, var(--color-steel)) 30% 44%,
				var(--rail-dark) 50% 58%,
				transparent 64%
			)
			calc(-0.5 * var(--rail-pitch)) 50% / var(--rail-pitch) 100% repeat-x;
	}
	/* The tick scale under the rail (dropped from the compact bar). */
	.truss::after {
		content: '';
		position: absolute;
		top: calc(100% + 2px);
		right: 0;
		left: 0;
		height: var(--tick-h);
		background: repeating-linear-gradient(
			90deg,
			color-mix(in srgb, var(--color-steel) 34%, transparent) 0 1px,
			transparent 1px 24px
		);
		-webkit-mask-image: linear-gradient(90deg, transparent, #000 6%, #000 94%, transparent);
		mask-image: linear-gradient(90deg, transparent, #000 6%, #000 94%, transparent);
	}
	/* A bracket at each truss node, from the rail's top face up to the
	   truss's vertical (TrussFragment.svelte): the head's line-art, sized
	   with the rail. The compact bar has no truss behind it to tie to. */
	.mount {
		position: absolute;
		bottom: calc(100% - 1px * var(--rail-s));
		left: calc(var(--node) * var(--rail-pitch));
		width: calc(20px * var(--rail-s));
		height: calc(10px * var(--rail-s));
		margin-left: calc(-10px * var(--rail-s));
		overflow: visible;
		opacity: 0.9;
		stroke-linecap: round;
		stroke-linejoin: round;
		transition: opacity 300ms ease;
	}
	.tab-menu[data-compact] .mount {
		opacity: 0;
	}
	/* The last node is the grid's end: on narrower screens, the rail's. */
	@media (max-width: 1099px) {
		.mount:nth-of-type(8) {
			display: none;
		}
	}
	/* The last tab ends at the rail's end stop. Up to about 920px its
	   centred label ("Skills", about 54px with its T-mark) would park the
	   head's right guide block (its outer face 47 units past the nozzle)
	   on the stop, so there the label keeps right only as far as leaves
	   room for that block, the stop (0.75 of the rail's 12 units) and the
	   arrival's overshoot (5px); wider, it stays centred under its node. */
	@media (max-width: 939px) {
		.tab:last-child {
			justify-content: flex-end;
			padding-inline-end: calc(
				var(--bead-reach) + 1.175 * var(--head-w) + 9px * var(--head-scale) + 8px
			);
		}
	}
	/* End stops: a block clamped over each end, with a gold bumper inside. */
	.cap {
		position: absolute;
		top: calc(-0.25 * var(--rail-h));
		bottom: calc(-0.25 * var(--rail-h));
		left: 0;
		width: calc(0.75 * var(--rail-h));
		border: 1px solid var(--rail-line);
		border-radius: 2px;
		background: var(--rig-ground);
		box-shadow: 0 0 6px color-mix(in srgb, var(--accent-coral) 30%, transparent);
	}
	.cap::after {
		content: '';
		position: absolute;
		top: 20%;
		right: 1px;
		bottom: 20%;
		width: 1.5px;
		border-radius: 1px;
		background: var(--accent-gold);
		box-shadow: 0 0 4px var(--accent-gold);
	}
	.cap.end {
		right: 0;
		left: auto;
	}
	.cap.end::after {
		right: auto;
		left: 1px;
	}
	/* The same rail edges, slot and ticks in gold, lit in a window that
	   follows the head along the track (a clip-path Web Animation; hidden
	   at rest). */
	.ticks-lit {
		height: calc(var(--rail-h) + 2px + var(--tick-h));
		opacity: 0;
		background:
			linear-gradient(var(--accent-gold), var(--accent-gold)) 0 0 / 100% 1.5px no-repeat,
			linear-gradient(var(--accent-gold), var(--accent-gold)) 0 calc(0.5 * var(--rail-h) - 0.5px) /
				100% 1px no-repeat,
			linear-gradient(var(--accent-gold), var(--accent-gold)) 0 calc(var(--rail-h) - 1px) / 100% 1px
				no-repeat,
			repeating-linear-gradient(90deg, var(--accent-gold) 0 1px, transparent 1px 24px) 0
				calc(var(--rail-h) + 2px) / 100% var(--tick-h) no-repeat;
		filter: drop-shadow(0 0 3px var(--accent-gold));
	}
	.toolpath {
		top: calc(var(--bead-y) + 3 * var(--layer-h));
		border-top: 1px dashed color-mix(in srgb, var(--color-steel) 18%, transparent);
	}

	/* The G-code readout: a status display at the track's right end, in a
	   column of its own (the tabs stop short of it), so no label, focus
	   ring or head ever reaches it. Wide screens only. */
	.readout {
		position: absolute;
		top: calc(var(--label-y) + 0.45rem);
		right: 0;
		display: none;
		width: var(--readout-w);
		color: color-mix(in srgb, var(--accent-gold) 80%, var(--color-text-muted));
		font: 400 0.625rem / 1 var(--font-mono);
		letter-spacing: 0.06em;
		text-align: right;
		white-space: nowrap;
		pointer-events: none;
	}
	@media (min-width: 1100px) {
		.tab-menu {
			--grid-end: var(--readout-w);
		}
		.readout {
			display: block;
		}
		.tabs {
			padding-right: var(--readout-w);
		}
	}

	.tabs {
		position: relative;
		z-index: 1;
		display: grid;
		grid-template-columns: repeat(var(--tab-count), minmax(0, 1fr));
		height: 100%;
	}
	.tab {
		position: relative;
		display: flex;
		align-items: flex-start;
		justify-content: center;
		gap: 0.45rem;
		min-width: 0;
		height: 100%;
		padding: var(--label-y) var(--space-3) 0;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-steel);
		font-size: clamp(0.9rem, 1.3vw, 1.05rem);
		line-height: var(--label-h);
		white-space: nowrap;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}
	/* Each label hangs from a truss node at the middle of its tab: a clamp
	   on the track and a thin hanger down to the label. */
	.hanger {
		position: absolute;
		top: calc(var(--track-y) + 0.5 * var(--rail-h) + 2px + var(--drop));
		left: 50%;
		width: 1px;
		height: max(
			0px,
			calc(var(--label-y) - var(--track-y) - 0.5 * var(--rail-h) - 6px - var(--drop))
		);
		background: linear-gradient(
			color-mix(in srgb, var(--color-steel) 60%, transparent),
			color-mix(in srgb, var(--color-steel) 12%, transparent)
		);
		pointer-events: none;
	}
	.hanger::before {
		content: '';
		position: absolute;
		top: -4px;
		left: -3px;
		width: 7px;
		height: 3px;
		border: 1px solid color-mix(in srgb, var(--color-steel) 70%, transparent);
		border-radius: 1px;
		background: var(--space-ground);
	}
	/* Focus ring around the label text, not the whole cell, clear of the
	   parked head (whose nozzle sits --bead-reach past the label). */
	.tab:focus-visible {
		outline: none;
	}
	.tab-label::after {
		content: '';
		position: absolute;
		inset: -0.3rem -0.45rem 0.05rem;
		border: 2px solid var(--accent-gold);
		border-radius: var(--radius-sm);
		opacity: 0;
		pointer-events: none;
	}
	.tab:focus-visible .tab-label::after {
		opacity: 1;
	}
	@media (forced-colors: active) {
		.tab-label::after {
			border-color: Highlight;
		}
	}
	/* T0…T3: the tool number, a quiet mono prefix. */
	.tab-tool {
		color: color-mix(in srgb, var(--accent-gold) 70%, var(--color-steel));
		font: 400 0.625rem / var(--label-h) var(--font-mono);
		letter-spacing: 0.08em;
	}
	.tab-label {
		position: relative;
		display: block;
		transition:
			translate var(--duration-base) var(--ease-out),
			color var(--duration-base) ease;
	}
	/* The printed ink: a cream copy of the label (generated content with
	   empty alt text, so assistive tech reads the label once), revealed
	   bottom-up. The steel label underneath keeps 4.5:1 on its own. */
	.tab-label::before {
		content: attr(data-ink);
		content: attr(data-ink) / '';
		position: absolute;
		inset: 0;
		color: var(--color-heading);
		clip-path: inset(100% 0 calc(-1 * var(--ink-bleed)) 0);
		pointer-events: none;
	}
	.tab[aria-selected='true'] .tab-label::before {
		clip-path: inset(calc(-1 * var(--ink-bleed)) 0);
	}
	@media (hover: hover) {
		.tab:hover .tab-label {
			translate: 0 -2px;
			color: color-mix(in srgb, var(--color-steel) 45%, var(--color-heading));
		}
		.tab:hover:not([aria-selected='true']) .tab-label::before {
			clip-path: inset(70% 0 calc(-1 * var(--ink-bleed)) 0);
			transition: clip-path var(--print-preview) steps(3, end);
		}
	}
	.tab:focus-visible .tab-label {
		translate: 0 -2px;
		color: color-mix(in srgb, var(--color-steel) 45%, var(--color-heading));
	}

	/* The printed underline: three extrusion layers, bottom to top, laid
	   left→right, right→left, left→right, under the label and on to the
	   nozzle. */
	.bead {
		position: absolute;
		top: calc(var(--bead-y) - var(--label-y));
		right: calc(-1 * var(--bead-reach));
		left: 0;
		height: calc(3 * var(--layer-h));
		pointer-events: none;
	}
	.layer {
		position: absolute;
		right: 0;
		left: 0;
		height: calc(var(--layer-h) + 0.5px);
		border-radius: 2px;
		transform: scaleX(0);
		transform-origin: 0 50%;
	}
	.layer:nth-child(1) {
		top: calc(2 * var(--layer-h));
		background: color-mix(in srgb, var(--accent-coral) 62%, black);
	}
	.layer:nth-child(2) {
		top: var(--layer-h);
		background: var(--accent-coral);
		transform-origin: 100% 50%;
	}
	.layer:nth-child(3) {
		top: 0;
		background: linear-gradient(
			90deg,
			var(--accent-coral-soft),
			var(--accent-gold) 60%,
			color-mix(in srgb, var(--accent-gold) 55%, var(--color-heading))
		);
		box-shadow: 0 0 9px color-mix(in srgb, var(--accent-gold) 45%, transparent);
	}
	.tab[aria-selected='true'] .layer {
		transform: none;
	}
	/* The fresh bead's heat (a glow over it, flashed per pass) and the steel
	   it cools to: both hidden at rest. */
	.bead::before,
	.bead::after {
		content: '';
		position: absolute;
		pointer-events: none;
		opacity: 0;
	}
	.bead::before {
		inset: 0;
		border-radius: 2px;
		background: color-mix(in srgb, var(--color-steel) 70%, var(--space-ground));
	}
	.bead::after {
		inset: -5px -4px;
		border-radius: 50%;
		background: radial-gradient(
			closest-side,
			color-mix(in srgb, var(--color-heading) 70%, var(--accent-gold)),
			color-mix(in srgb, var(--accent-gold) 45%, transparent) 55%,
			transparent
		);
	}

	/* The toolhead, parked with its nozzle on the right end of the bead
	   and its carriage on the track. --lean-* (set while another tab is
	   previewed) ease it toward that tab; the print path itself is a Web
	   Animation on `transform`, which composes with this `translate` and
	   `rotate`. Its ghosts share the box. */
	.head,
	.ghost {
		position: absolute;
		bottom: 100%;
		left: 100%;
		width: var(--head-w);
		height: var(--head-h);
		margin-left: calc(-0.5 * var(--head-w));
		transform-origin: 50% var(--head-carriage);
		pointer-events: none;
	}
	.head {
		z-index: 2;
		translate: var(--lean-x, 0px) var(--lean-y, 0px);
		rotate: var(--lean-r, 0deg);
		transition:
			translate var(--print-lean) var(--ease-out),
			rotate var(--print-lean) var(--ease-out);
	}
	.ghost {
		z-index: 1;
		opacity: 0;
	}
	.head svg,
	.ghost svg {
		display: block;
		width: 100%;
		height: 100%;
		overflow: visible;
		/* Compact: scaled about the nozzle tip, which stays on the bead. */
		scale: var(--compact);
		transform-origin: 50% 100%;
	}
	.ghost svg {
		fill: color-mix(in srgb, var(--color-steel) 55%, var(--accent-gold));
	}
	/* The head's drawing: the station's slicer-preview inks (TrussFragment
	   .svelte), a warm glow around its lines, the machine itself a little
	   transparent so the truss shows through it. */
	.rig {
		filter: drop-shadow(0 0 1.2px color-mix(in srgb, var(--accent-coral) 70%, transparent));
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.art {
		opacity: var(--rig-opacity);
	}
	/* Every part an island: a dark ground (so parts read over one another
	   and over the truss) inside a cream perimeter. */
	.body {
		fill: var(--rig-ground);
		stroke: var(--color-heading);
		stroke-width: var(--rig-line);
	}
	/* Infill on the large faces, alternating direction like a print's layers. */
	.hatch {
		fill: url(#ph-infill);
		stroke: none;
	}
	.hatch.b {
		fill: url(#ph-infill-b);
	}
	.infill-line {
		fill: none;
		stroke: var(--color-text);
		stroke-width: 0.26;
		stroke-opacity: 0.5;
	}
	.detail {
		fill: none;
		stroke: var(--color-heading);
		stroke-width: calc(0.7 * var(--rig-line));
		stroke-opacity: 0.62;
	}
	.detail.faint {
		stroke-opacity: 0.36;
	}
	.pin {
		fill: none;
		stroke: var(--color-heading);
		stroke-width: 1;
		stroke-opacity: 0.8;
	}
	/* The hot parts (sock, heater, thermistor, their wiring) in the
	   station's orange; the nozzle in gold. */
	.hot.body,
	.hot.detail,
	.hot.hidden,
	.hot.wire {
		stroke: color-mix(in srgb, var(--accent-coral) 55%, var(--accent-gold));
	}
	.hot.body {
		fill: color-mix(in srgb, var(--accent-coral) 14%, var(--rig-ground));
	}
	.hot.hatch {
		fill: url(#ph-infill-b);
		opacity: 0.7;
	}
	.hidden {
		fill: none;
		stroke: var(--color-heading);
		stroke-width: calc(0.6 * var(--rig-line));
		stroke-dasharray: 0.9 0.8;
		stroke-opacity: 0.7;
	}
	.wire {
		fill: none;
		stroke: color-mix(in srgb, var(--color-steel) 70%, var(--color-heading));
		stroke-width: calc(0.8 * var(--rig-line));
	}
	.brass.body,
	.brass.detail {
		stroke: var(--accent-gold);
	}
	.brass.body {
		fill: color-mix(in srgb, var(--accent-gold) 18%, var(--rig-ground));
	}
	.gear {
		fill: none;
		stroke: var(--accent-gold);
		stroke-width: 0.9;
		stroke-dasharray: 0.62 0.52;
	}
	.strand-in {
		fill: none;
		stroke: var(--accent-coral-soft);
		stroke-width: 0.8;
	}
	/* The feed: a translucent tube with the filament inside, drawn as a
	   travel move, both fading along the track behind the head. */
	.tube {
		fill: none;
		stroke: url(#ph-feed);
		stroke-width: 2.8;
	}
	.feed-near {
		stop-color: var(--color-heading);
		stop-opacity: 0.32;
	}
	.feed-far {
		stop-color: var(--color-heading);
		stop-opacity: 0.06;
	}
	.filament {
		fill: none;
		stroke: url(#ph-feed-filament);
		stroke-width: 0.8;
		stroke-dasharray: 1.6 2.2;
	}
	.filament-near {
		stop-color: var(--accent-coral-soft);
	}
	.filament-far {
		stop-color: var(--accent-coral-soft);
		stop-opacity: 0.15;
	}
	.filament-run {
		fill: none;
		stroke: var(--color-heading);
		stroke-width: 1.2;
		stroke-dasharray: 2 9;
		opacity: 0;
	}
	.blades {
		fill: var(--rig-ground);
		stroke: var(--color-heading);
		stroke-width: calc(0.6 * var(--rig-line));
		transform-origin: 0 0;
	}
	.impeller {
		fill: none;
		stroke: var(--color-heading);
		stroke-width: 0.45;
		stroke-opacity: 0.7;
		transform-origin: 0 0;
	}
	.trav {
		fill: none;
		stroke: var(--accent-gold);
		stroke-width: 0.5;
		stroke-dasharray: 1.2 1.6;
		stroke-opacity: 0.9;
	}
	.seam {
		fill: var(--accent-gold);
	}
	.hot-core {
		stop-color: var(--color-heading);
		stop-opacity: 0.95;
	}
	.hot-mid {
		stop-color: var(--accent-gold);
		stop-opacity: 0.55;
	}
	.hot-edge {
		stop-color: var(--accent-coral);
		stop-opacity: 0;
	}
	/* Status LED: ion blue at rest, gold while printing. */
	.led-idle {
		fill: var(--accent-ion);
	}
	.led-hot {
		fill: var(--accent-gold);
		opacity: 0;
	}
	.led .halo {
		opacity: 0.28;
	}
	.tip-glow {
		fill: url(#ph-hot);
		opacity: 0.4;
		transition: opacity var(--print-lean) ease;
	}
	.tip {
		fill: color-mix(in srgb, var(--color-heading) 60%, var(--accent-gold));
	}
	.shimmer {
		fill: none;
		stroke: color-mix(in srgb, var(--accent-gold) 50%, transparent);
		stroke-width: 0.5;
		opacity: 0;
	}
	.strand {
		fill: none;
		stroke: color-mix(in srgb, var(--color-heading) 50%, var(--accent-gold));
		stroke-width: 1.1;
		stroke-linecap: round;
		opacity: 0;
	}
	/* A previewed move (hover or focus): the nozzle comes up to heat. */
	.tab-menu:is([data-travel='left'], [data-travel='right']) .tip-glow {
		opacity: 0.9;
	}
	/* The heat at the tip: a soft glow, blooming when the nozzle lands. */
	.melt {
		position: absolute;
		bottom: calc(-0.8rem * var(--head-scale));
		left: 50%;
		width: calc(1.6rem * var(--head-scale));
		height: calc(1.6rem * var(--head-scale));
		margin-left: calc(-0.8rem * var(--head-scale));
		border-radius: 50%;
		background: radial-gradient(
			circle,
			color-mix(in srgb, var(--color-heading) 85%, var(--accent-gold)) 0%,
			color-mix(in srgb, var(--accent-coral) 55%, transparent) 34%,
			transparent 70%
		);
		opacity: 0.3;
		pointer-events: none;
	}

	/* The travel preview: a marching gold dashed line along the track from
	   the parked nozzle to the start of the previewed tab's underline,
	   drawn in with clip-path, ending in a ring. */
	.travel {
		position: absolute;
		top: calc(var(--track-y) - 1px + var(--drop));
		left: var(--travel-x, 0px);
		width: var(--travel-w, 0px);
		height: 2px;
		pointer-events: none;
		opacity: 0;
		clip-path: inset(-6px 100% -6px -6px);
		transition:
			clip-path var(--print-preview) var(--ease-out),
			opacity var(--duration-fast) ease;
	}
	.travel-dash {
		position: absolute;
		inset: 0;
		overflow: hidden;
	}
	.travel-dash::before {
		content: '';
		position: absolute;
		top: 0;
		bottom: 0;
		left: calc(-1 * var(--travel-dash));
		width: calc(100% + 2 * var(--travel-dash));
		background: repeating-linear-gradient(
			90deg,
			var(--accent-gold) 0 6px,
			transparent 6px var(--travel-dash)
		);
	}
	.travel::after {
		content: '';
		position: absolute;
		top: -5px;
		right: -6px;
		width: 12px;
		height: 12px;
		border: 1.5px solid var(--accent-gold);
		border-radius: 50%;
		box-shadow: 0 0 10px color-mix(in srgb, var(--accent-gold) 60%, transparent);
	}
	[data-travel='left'] .travel {
		clip-path: inset(-6px -6px -6px 100%);
	}
	[data-travel='left'] .travel::after {
		right: auto;
		left: -6px;
	}
	[data-travel='right'] .travel,
	[data-travel='left'] .travel {
		opacity: 0.95;
		clip-path: inset(-6px);
	}
	[data-travel='right'] .travel-dash::before {
		animation: travel-march var(--print-march) linear infinite;
	}
	[data-travel='left'] .travel-dash::before {
		animation: travel-march var(--print-march) linear infinite reverse;
	}
	/* A real move replaces the preview at once. */
	.tab-menu:has(.printing) .travel {
		opacity: 0;
		transition: none;
	}
	@keyframes travel-march {
		to {
			transform: translateX(var(--travel-dash));
		}
	}

	/* Printing: the bead layers extrude once the head arrives, the ink
	   prints up through the label, the fresh bead glows per pass, the LED
	   turns gold and blinks, the fans spin, the filament feeds, the nozzle
	   runs hot (a strand to the bead, heat shimmer). */
	.printing .layer {
		animation: bead-lay var(--print-layer) linear both;
	}
	.printing .layer:nth-child(1) {
		animation-delay: var(--print-travel);
	}
	.printing .layer:nth-child(2) {
		animation-delay: calc(var(--print-travel) + var(--print-layer));
	}
	.printing .layer:nth-child(3) {
		animation-delay: calc(var(--print-travel) + 2 * var(--print-layer));
	}
	@keyframes bead-lay {
		from {
			transform: scaleX(0);
		}
		to {
			transform: none;
		}
	}
	.printing .bead::after {
		animation: bead-heat calc(3 * var(--print-layer) + 320ms) ease-out var(--print-travel) both;
	}
	@keyframes bead-heat {
		0% {
			opacity: 0;
		}
		12% {
			opacity: 0.75;
		}
		26% {
			opacity: 0.45;
		}
		36% {
			opacity: 0.85;
		}
		52% {
			opacity: 0.5;
		}
		62% {
			opacity: 1;
		}
		100% {
			opacity: 0;
		}
	}
	.printing .tab-label::before {
		animation: ink-print calc(3 * var(--print-layer)) steps(6, jump-start) var(--print-travel) both;
	}
	@keyframes ink-print {
		from {
			clip-path: inset(100% 0 calc(-1 * var(--ink-bleed)) 0);
		}
		to {
			clip-path: inset(calc(-1 * var(--ink-bleed)) 0);
		}
	}
	.printing .led-idle {
		opacity: 0;
	}
	.printing .led-hot {
		opacity: 1;
		animation: led-blink var(--print-blink) steps(1, end) var(--print-travel) 6;
	}
	@keyframes led-blink {
		0% {
			opacity: 1;
		}
		50% {
			opacity: 0.3;
		}
	}
	.tab-menu .tab.printing .rig .blades {
		animation: spin 220ms linear infinite;
	}
	.tab-menu .tab.printing .rig .impeller {
		animation: spin 160ms linear infinite;
	}
	@keyframes spin {
		from {
			transform: rotate(0deg);
		}
		to {
			transform: rotate(360deg);
		}
	}
	.tab-menu .tab.printing .rig .filament-run {
		animation: feed calc(var(--print-travel) + 3 * var(--print-layer)) linear both;
	}
	@keyframes feed {
		0% {
			opacity: 0.7;
			stroke-dashoffset: 0;
		}
		100% {
			opacity: 0;
			stroke-dashoffset: -44;
		}
	}
	.tab-menu .tab.printing .rig .tip-glow {
		animation: tip-hot calc(var(--print-travel) + 3 * var(--print-layer) + 300ms) ease-out both;
	}
	@keyframes tip-hot {
		0% {
			opacity: 0.6;
		}
		40%,
		70% {
			opacity: 1;
		}
		100% {
			opacity: 0.4;
		}
	}
	.printing .strand {
		animation: strand calc(3 * var(--print-layer)) linear var(--print-travel) both;
	}
	@keyframes strand {
		0%,
		90% {
			opacity: 1;
		}
		100% {
			opacity: 0;
		}
	}
	.printing .shimmer {
		animation: shimmer 420ms ease-out var(--print-travel) 2;
	}
	@keyframes shimmer {
		0% {
			opacity: 0;
			transform: translateY(2px);
		}
		40% {
			opacity: 0.9;
		}
		100% {
			opacity: 0;
			transform: translateY(-4px);
		}
	}

	/* The tab the head left: its bead dims to steel and retracts, its ink
	   fades back to the steel label. */
	.cooling .layer {
		transform: none;
	}
	.cooling .bead {
		transform-origin: 0 50%;
		animation: bead-cool var(--print-cool) ease-in both;
	}
	.cooling .bead::before {
		animation: bead-steel var(--print-cool) ease-out both;
	}
	.cooling .tab-label::before {
		animation: ink-cool var(--print-cool) steps(4, end) both;
	}
	@keyframes bead-cool {
		0%,
		25% {
			transform: none;
			opacity: 1;
		}
		100% {
			transform: scaleX(0);
			opacity: 0.4;
		}
	}
	@keyframes bead-steel {
		to {
			opacity: 0.85;
		}
	}
	@keyframes ink-cool {
		from {
			clip-path: inset(calc(-1 * var(--ink-bleed)) 0);
		}
		to {
			clip-path: inset(0 0 100% 0);
		}
	}

	/* The light of a print (Web Animations only; invisible at rest). */
	.fx {
		position: absolute;
		inset: 0;
		z-index: 2;
		pointer-events: none;
	}
	.beam,
	.beam-hot {
		position: absolute;
		top: var(--tip-y, 0px);
		right: 0;
		left: 0;
		height: var(--beam-h, 0px);
		opacity: 0;
		clip-path: polygon(0 0, 0 0, 0 0);
	}
	.beam {
		background: linear-gradient(
			color-mix(in srgb, var(--accent-gold) 34%, transparent),
			color-mix(in srgb, var(--accent-gold) 9%, transparent) 55%,
			color-mix(in srgb, var(--accent-gold) 16%, transparent)
		);
	}
	.beam-hot {
		background: linear-gradient(
			color-mix(in srgb, var(--color-heading) 70%, transparent),
			color-mix(in srgb, var(--accent-gold) 26%, transparent) 45%,
			color-mix(in srgb, var(--accent-gold) 30%, transparent)
		);
	}
	.scan {
		position: absolute;
		top: var(--scan-top, 100%);
		right: 0;
		left: 0;
		height: 2px;
		margin-top: -1px;
		border-radius: 1px;
		opacity: 0;
		background: linear-gradient(
			90deg,
			transparent,
			var(--accent-gold) 6%,
			color-mix(in srgb, var(--accent-gold) 40%, var(--color-heading)) 50%,
			var(--accent-gold) 94%,
			transparent
		);
		box-shadow: 0 0 14px 2px color-mix(in srgb, var(--accent-gold) 50%, transparent);
	}
	/* The warm afterglow on the layer just printed, below the line. */
	.scan::after {
		content: '';
		position: absolute;
		top: 2px;
		right: 0;
		left: 0;
		height: 1.25rem;
		background: linear-gradient(
			color-mix(in srgb, var(--accent-gold) 16%, transparent),
			transparent
		);
	}
	.scan-hot {
		position: absolute;
		top: -4px;
		left: 0;
		width: 8rem;
		height: 10px;
		margin-left: -4rem;
		border-radius: 50%;
		background: radial-gradient(
			closest-side,
			var(--color-heading),
			color-mix(in srgb, var(--accent-gold) 70%, transparent) 45%,
			transparent
		);
		opacity: 0;
	}
	.sparks {
		position: absolute;
		top: var(--tip-y, 0px);
		left: var(--tip-x, 0px);
	}
	.spark {
		position: absolute;
		top: -1.25px;
		left: -5px;
		width: 10px;
		height: 2.5px;
		border-radius: 2px;
		background: linear-gradient(90deg, transparent, var(--accent-gold) 45%, var(--color-heading));
		box-shadow: 0 0 6px 1px color-mix(in srgb, var(--accent-gold) 70%, transparent);
		opacity: 0;
	}
	.spark:nth-child(3n) {
		background: linear-gradient(
			90deg,
			transparent,
			var(--accent-coral-soft) 45%,
			var(--color-heading)
		);
	}
	.spark:nth-child(4n) {
		width: 7px;
		height: 3px;
	}

	/* Phones and small tablets: the tabs keep one line and the bar scrolls
	   sideways if it must, fading at an edge that hides more tabs; each tab
	   leaves room on its right for the parked head, which is smaller and
	   drops its drag chain. */
	@media (max-width: 760px) {
		.tab-menu {
			--head-scale: 0.8;
			--head-top: 8px;
			--compact-scale: 0.78;
			--bead-reach: 1rem;
		}
		.tabs {
			--fade-start: 0px;
			--fade-end: 0px;
			display: flex;
			justify-content: space-between;
			overflow-x: auto;
			overflow-y: hidden;
			overscroll-behavior-x: contain;
			scrollbar-width: none;
			-webkit-mask-image: linear-gradient(
				90deg,
				transparent,
				#000 var(--fade-start),
				#000 calc(100% - var(--fade-end)),
				transparent
			);
			mask-image: linear-gradient(
				90deg,
				transparent,
				#000 var(--fade-start),
				#000 calc(100% - var(--fade-end)),
				transparent
			);
		}
		.tabs[data-edge-start] {
			--fade-start: 1.25rem;
		}
		.tabs[data-edge-end] {
			--fade-end: 1.25rem;
		}
		.tabs::-webkit-scrollbar {
			display: none;
		}
		.tab {
			flex: 0 0 auto;
			padding-inline: var(--space-2) calc(var(--space-2) + var(--bead-reach) + 0.55 * var(--head-w));
			font-size: var(--text-sm);
		}
		.tab-tool,
		.chain {
			display: none;
		}
		.truss::after,
		.ticks-lit,
		.toolpath {
			-webkit-mask-image: linear-gradient(90deg, transparent, #000 3%, #000 97%, transparent);
			mask-image: linear-gradient(90deg, transparent, #000 3%, #000 97%, transparent);
		}
	}
	@media (max-width: 620px) {
		.tab-menu {
			--head-scale: 0.6;
			--compact-scale: 0.82;
			--label-h: 1.3rem;
			--layer-h: 0.14rem;
			/* At this size the lines carry more weight and infill would blur. */
			--rig-line: 0.85;
			--rig-opacity: 0.85;
		}
		.hatch {
			display: none;
		}
	}

	/* The arrival (`rise`): scrubbed by the page's --hero-runway view
	   timeline, as the runway's end crosses the window. The camera flies
	   past the station first (TrussFragment.svelte; the track rides with its
	   front face, --station-fly-range); once it rests, the tabs fade up,
	   the head slides in from off-screen along the track and settles on the
	   active tab, and wakes: its fans
	   spin up, the LED flares and the nozzle comes up to heat; all at rest
	   well before the bar sticks (exit 100% less the header). Only
	   transform, opacity and clip-path: the bar is clickable throughout, and
	   a click mid-rise works (selectTab scrolls the rest of the way). */
	@supports (animation-timeline: view()) and (timeline-scope: none) {
		@media screen and (scripting: enabled) and (prefers-reduced-motion: no-preference) and (min-height: 34rem) {
			:global(html:not([data-gcode='on'])) [data-rise] .truss {
				animation: rail-fly var(--station-fly-ease) both;
				animation-timeline: --hero-runway;
				animation-range: var(--station-fly-range);
			}
			:global(html:not([data-gcode='on'])) [data-rise] :is(.tabs, .readout, .toolpath) {
				animation: tabs-rise cubic-bezier(0.33, 1, 0.68, 1) both;
				animation-timeline: --hero-runway;
				animation-range: exit 32% exit 50%;
			}
			:global(html:not([data-gcode='on'])) [data-rise] .head svg {
				animation: head-arrive linear both;
				animation-timeline: --hero-runway;
				animation-range: exit 44% exit 66%;
			}
			/* The left end stop lifts off as the head comes in from the left
			   and clamps back on once it has passed (its block clears the
			   stop from about exit 53% at every width), so the head never
			   runs through it. */
			:global(html:not([data-gcode='on'])) [data-rise] .cap:not(.end) {
				animation: cap-gate linear both;
				animation-timeline: --hero-runway;
				animation-range: exit 44% exit 60%;
			}
			:global(html:not([data-gcode='on'])) [data-rise] .blades {
				animation: fan-wake cubic-bezier(0.2, 0.6, 0.3, 1) both;
				animation-timeline: --hero-runway;
				animation-range: exit 56% exit 76%;
			}
			:global(html:not([data-gcode='on'])) [data-rise] .led-idle .halo {
				animation: led-wake linear both;
				animation-timeline: --hero-runway;
				animation-range: exit 64% exit 76%;
			}
			:global(html:not([data-gcode='on'])) [data-rise] .tip-glow {
				animation: tip-wake linear both;
				animation-timeline: --hero-runway;
				animation-range: exit 62% exit 76%;
			}
		}
	}
	/* The station's front-face keyframes (TrussFragment.svelte, frag-fly):
	   the track is that face's lower chord. */
	@keyframes rail-fly {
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
	@keyframes tabs-rise {
		from {
			opacity: 0;
			translate: 0 0.6rem;
		}
	}
	/* In from the left along the track: hard acceleration off-screen, a
	   long deceleration, a few px past the mark and back. */
	@keyframes head-arrive {
		0% {
			opacity: 0;
			transform: translateX(-110vw);
			animation-timing-function: cubic-bezier(0.25, 0.8, 0.4, 1);
		}
		6% {
			opacity: 1;
		}
		84% {
			transform: translateX(5px);
			animation-timing-function: ease-in-out;
		}
		100% {
			transform: none;
		}
	}
	@keyframes cap-gate {
		12.5%,
		68.75% {
			opacity: 0;
			translate: 0 calc(-0.75 * var(--rail-h));
			animation-timing-function: cubic-bezier(0.33, 1, 0.68, 1);
		}
	}
	@keyframes fan-wake {
		from {
			transform: rotate(-1080deg);
		}
	}
	@keyframes led-wake {
		0% {
			opacity: 0;
		}
		55% {
			opacity: 1;
		}
		100% {
			opacity: 0.28;
		}
	}
	@keyframes tip-wake {
		0% {
			opacity: 0;
		}
		60% {
			opacity: 0.85;
		}
		100% {
			opacity: 0.4;
		}
	}

	/* The G-code plate view and print: everything in its finished place. */
	:global(html[data-gcode='on']) .tab-label::before,
	:global(html[data-gcode='on']) .travel,
	:global(html[data-gcode='on']) .fx,
	:global(html[data-gcode='on']) .ticks-lit,
	:global(html[data-gcode='on']) .ghost {
		display: none;
	}
	:global(html[data-gcode='on']) .tab[aria-selected='true'] .tab-label {
		color: var(--color-heading);
	}
	:global(html[data-gcode='on']) .tab * {
		animation: none !important;
	}
	@media print {
		.tab-label::before,
		.travel,
		.fx,
		.ticks-lit,
		.mount,
		.ghost {
			display: none;
		}
		.tab[aria-selected='true'] .tab-label {
			color: var(--color-heading);
		}
		.tab * {
			animation: none !important;
		}
	}
	/* High-contrast modes drop the bead's colours: underline the label. */
	@media (forced-colors: active) {
		.tab[aria-selected='true'] .tab-label {
			text-decoration: underline 2px;
			text-underline-offset: 0.35em;
		}
		.fx,
		.ticks-lit,
		.mount,
		.ghost {
			display: none;
		}
	}
</style>
