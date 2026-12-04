<script>
	import { sitePath } from '#lib/paths.js';
	import HelixHero from '#lib/components/hero/helix/HelixHero.svelte';
	import { nameLines } from '#lib/components/hero/helix/letters.js';
	import ContentCard from '#lib/components/cards/ContentCard.svelte';
	import GraphView from '#lib/graph/GraphView.svelte';
	import SkillsRadar from '#lib/components/charts/SkillsRadar.svelte';
	import { onDestroy } from 'svelte';
	import PrintHeadTabs from '#lib/components/ui/PrintHeadTabs.svelte';
	import { PRINT_CLASS } from '#lib/design/effects/printReveal.js';
	import { glideTo } from '#lib/design/effects/glide.js';
	import { cv, cvProjectPath } from '#lib/content/cv.js';

	let { data } = $props();

	/** The name as letter spans (one line per word), for the hero's letter motion. */
	const nameLetters = nameLines(cv.name);
	/** The hero's scroll runway (the hold, where motion runs) and its sticky stage. */
	/** @type {HTMLElement | undefined} */
	let landing = $state();
	/** @type {HTMLDivElement | undefined} */
	let stage = $state();
	/** @type {HTMLElement | undefined} */
	let heroName = $state();
	/** @type {HTMLDivElement | undefined} */
	let flow = $state();
	/** @type {HTMLDivElement | undefined} */
	let universe = $state();
	/** The hero scene's status (HelixHero.svelte): the canvas shows once it is 'ready'. */
	let heroStatus = $state(/** @type {'static' | 'loading' | 'ready' | 'fallback'} */ ('static'));

	const tabs = ['Projects', 'Education', 'Work Experience', 'Skills'];
	let activeTab = $state('Projects');
	/** @type {HTMLDivElement | undefined} */
	let tabAnchor = $state();
	/** The panel just left by a printed switch: it fades out in place, out of flow. */
	let leaving = $state(/** @type {string | null} */ (null));
	let leaveAt = $state({ top: 0, left: 0 });
	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let leaveTimer;
	/** @type {number | undefined} */
	let scrollFrame;
	/** Stops the scroll cue's glide down to the tab bar, while it runs. */
	/** @type {(() => void) | undefined} */
	let stopGlide;
	/**
	 * The scroll cue is gone once the page has moved this share of the
	 * window (the JS path: reduced motion and engines without scroll
	 * timelines; elsewhere CSS fades it with the scroll itself).
	 */
	const CUE_GONE_AT = 0.04;
	let cueGone = $state(false);

	/**
	 * @param {number} count
	 * @param {string} noun
	 */
	function countOf(count, noun) {
		return `${count} ${noun}${count === 1 ? '' : 's'}`;
	}

	/**
	 * Channel counts: an honest empty state instead of "0 notes".
	 * @param {number} count
	 * @param {string} noun
	 */
	function plural(count, noun) {
		return count === 0 ? `No ${noun}s yet` : countOf(count, noun);
	}

	/** @param {string[]} words */
	function listOf(words) {
		if (words.length <= 1) return words.join('');
		return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
	}

	let graphCounts = $derived.by(() => {
		/** @type {Record<string, number>} */
		const byKind = {};
		for (const node of data.graphData.nodes) byKind[node.kind] = (byKind[node.kind] ?? 0) + 1;
		return byKind;
	});

	let channels = $derived([
		{
			path: '/projects',
			section: 'projects',
			number: '01',
			title: 'Projects',
			count: plural(data.counts.projects, 'project'),
			text: 'Applied AI, computer vision, 3D toolpaths, RAG, and full-stack systems.'
		},
		{
			path: '/diy',
			section: 'diy',
			number: '02',
			title: 'DIY',
			count: plural(data.counts.diy, 'note'),
			text: 'Miniatures, 3D printing, and hands-on builds.'
		},
		{
			path: '/sport',
			section: 'sport',
			number: '03',
			title: 'Sport',
			count: plural(data.counts.sport, 'note'),
			text: data.sportDisciplines.length
				? `Notes on ${listOf(data.sportDisciplines.map((label) => label.toLowerCase()))} so far.`
				: 'Hiking, boxing, diving, and table tennis.'
		},
		{
			path: '/insights',
			section: 'insights',
			number: '04',
			title: 'Insights',
			count: `${plural(graphCounts.field ?? 0, 'field')} · ${plural(graphCounts.org ?? 0, 'organisation')}`,
			text: 'The knowledge graph, project flow, skills profile, and GitHub activity.'
		}
	]);

	function prefersReducedMotion() {
		return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	}

	/**
	 * Show a tab's panel and bring the tab bar to the top of the flow. With
	 * `print`, PrintHeadTabs prints the new panel in under its beam, so the
	 * old one fades out where it was, and a stuck bar jumps (rather than
	 * scrolls) to the new panel's top so the beam lines up with it at once.
	 * @param {string} tab
	 * @param {{ print: boolean }} options
	 */
	function selectTab(tab, { print }) {
		const previous = activeTab;
		const changed = tab !== previous;
		const anchorTop = tabAnchor?.getBoundingClientRect().top ?? 0;
		const headerHeight = tabAnchor
			? parseFloat(getComputedStyle(tabAnchor).scrollMarginTop) || 0
			: 0;
		const stuck = anchorTop < headerHeight - 1;
		if (changed && print) {
			// The panel print shows its own heading: the scroll-in heading
			// print must not hide it a second time.
			for (const heading of document
				.getElementById(panelId(tab))
				?.querySelectorAll(`.${PRINT_CLASS.armed}`) ?? []) {
				heading.classList.remove(PRINT_CLASS.armed, PRINT_CLASS.nozzle, PRINT_CLASS.printing);
			}
			leave(previous, stuck ? anchorTop - headerHeight : 0);
		}
		activeTab = tab;
		stopGlide?.();
		stopGlide = undefined;
		if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame);
		scrollFrame = requestAnimationFrame(() => {
			scrollFrame = undefined;
			tabAnchor?.scrollIntoView({
				behavior: prefersReducedMotion() || (print && stuck) ? 'instant' : 'smooth',
				block: 'start'
			});
		});
	}

	/**
	 * Keep the old panel on screen, out of flow, while it fades: `shift` is
	 * how far the page is about to jump, so it stays where the eye left it.
	 * @param {string} tab
	 * @param {number} shift
	 */
	function leave(tab, shift) {
		const panel = document.getElementById(panelId(tab));
		if (!panel || panel.hidden) return;
		leaveAt = { top: panel.offsetTop + shift, left: panel.offsetLeft };
		leaving = tab;
		clearTimeout(leaveTimer);
		leaveTimer = setTimeout(endLeave, 700);
	}

	function endLeave() {
		clearTimeout(leaveTimer);
		leaving = null;
	}

	/** @param {AnimationEvent} event */
	function onPanelAnimationEnd(event) {
		if (event.target === event.currentTarget && event.animationName.endsWith('panel-leave')) {
			endLeave();
		}
	}

	/**
	 * The hold (CSS: the runway's spacer) comes and goes with the scene: on
	 * from the first paint where it can run, off for a scene that fails or
	 * loses its context and in the G-code view. When it switches while the
	 * tab section is on screen, keep that content where it was, unless the
	 * browser's own scroll anchoring already has.
	 */
	$effect(() => {
		const runway = landing;
		const hero = stage;
		const anchor = tabAnchor;
		if (!runway || !hero || !anchor) return;
		const holding = () => runway.offsetHeight - hero.offsetHeight > 1;
		let held = holding();
		let lastY = window.scrollY;
		let lastHeight = runway.offsetHeight;
		const onScroll = () => {
			lastY = window.scrollY;
		};
		const observer = new ResizeObserver(() => {
			const height = runway.offsetHeight;
			const delta = height - lastHeight;
			lastHeight = height;
			const now = holding();
			if (now === held) return;
			held = now;
			const y = window.scrollY;
			// Scroll anchoring moved the page with the change already.
			if (Math.abs(y - lastY - delta) < 2) return;
			// Where the tab anchor was on screen before the change.
			const before = anchor.getBoundingClientRect().top + (y - lastY) - delta;
			if (before < window.innerHeight) window.scrollTo({ top: lastY + delta, behavior: 'instant' });
		});
		observer.observe(runway);
		window.addEventListener('scroll', onScroll, { passive: true });
		return () => {
			observer.disconnect();
			window.removeEventListener('scroll', onScroll);
		};
	});

	$effect(() => {
		let frame = 0;
		const update = () => {
			frame = 0;
			cueGone = window.scrollY > CUE_GONE_AT * window.innerHeight;
		};
		const schedule = () => {
			if (!frame) frame = requestAnimationFrame(update);
		};
		update();
		window.addEventListener('scroll', schedule, { passive: true });
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener('scroll', schedule);
		};
	});

	/**
	 * The scroll cue: down to the tab bar in a slow glide (glide.js, about
	 * three seconds), so the hold's whole choreography plays on the way: the
	 * stars rain, the sign leaves, the station flies in and the head arrives
	 * as the bar sticks. Any wheel, touch, press, scroll key or scroll of the
	 * reader's own (the scrollbar) hands the page back at once; reduced
	 * motion jumps. Without scripts the link's own #portfolio jump does the
	 * same. From the keyboard, focus follows to the active tab once the
	 * glide arrives (not when the reader stopped it), so the next key works
	 * the tabs.
	 * @param {MouseEvent} event
	 */
	function toPortfolio(event) {
		const anchor = tabAnchor;
		if (!anchor) return;
		event.preventDefault();
		const keyboard = event.detail === 0;
		stopGlide?.();
		// Where the anchor sits under the header (its scroll margin): read
		// every frame, so a hold that comes or goes mid-glide moves it along.
		const target = () =>
			window.scrollY +
			anchor.getBoundingClientRect().top -
			(parseFloat(getComputedStyle(anchor).scrollMarginTop) || 0);
		stopGlide = glideTo(target, {
			duration: prefersReducedMotion() ? 0 : undefined,
			// Focus follows only a glide that arrived: one the reader stopped
			// leaves the tabs off screen, where a focused tab would scroll.
			onEnd: (arrived) => {
				stopGlide = undefined;
				if (arrived && keyboard)
					document.getElementById(tabId(activeTab))?.focus({ preventScroll: true });
			}
		});
	}

	onDestroy(() => {
		clearTimeout(leaveTimer);
		if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame);
		stopGlide?.();
	});

	/** @param {string} tab */
	function tabId(tab) {
		return `home-tab-${tab.toLowerCase().replaceAll(' ', '-')}`;
	}

	/** @param {string} tab */
	function panelId(tab) {
		return `${tabId(tab)}-panel`;
	}
</script>

<svelte:head>
	<title>{cv.name} — {cv.headline}</title>
	<meta
		name="description"
		content="{cv.headline} in {cv.location} building applied machine-learning systems, computer-vision pipelines, 3D geometry and toolpath software for multi-axis manufacturing, and full-stack products."
	/>
</svelte:head>

<div class="tab-flow" data-hero={heroStatus} bind:this={flow}>
	<!-- The universe behind the hero and the tab section: a static starfield
	     (no JS, reduced motion, no WebGL, context lost), and over it the one
	     WebGL canvas of the page once its scene is ready. Sticky to the
	     window while the flow is on screen; it leaves with the flow. -->
	<div class="universe-track" aria-hidden="true">
		<div class="universe" bind:this={universe}></div>
	</div>
	<!-- The hero is a scroll runway where motion runs: its stage (one window)
	     holds still while the scene scrubs (the stars rain, the camera pulls
	     back and tilts up, the nebula dims and the sign recedes until it is
	     gone) and the copy slides up and fades; then the stage leaves, the
	     camera flies past the station behind the tab bar and the bar comes in
	     (PrintHeadTabs, `rise`) as the rain settles into the still universe. Without that motion (no JS, reduced motion, no WebGL, the
	     G-code view, print) there is no hold: the hero, then the tab bar. -->
	<section class="landing" data-no-nozzle bind:this={landing}>
		<div class="stage" bind:this={stage}>
			<!-- Background: the static photo and sign, replaced by the WebGL Eye
			     of the Helix where it can run (HelixHero.svelte; its canvas is the
			     universe above, behind this section). -->
			<HelixHero
				landing={stage}
				runway={landing}
				name={heroName}
				{universe}
				{flow}
				bind:status={heroStatus}
			/>
			<div class="shell hero-inner scroll-drift">
				<div class="hero-copy">
					<p class="eyebrow">{cv.headline} · {cv.location}</p>
					<!-- Letter spans for the hero's hover and hold motion; the accessible
				     name is the label. data-no-print: the layer-print reveal leaves it alone. -->
					<h1 bind:this={heroName} aria-label={cv.name} data-no-print>
						{#each nameLetters as line, index (index)}{#if index > 0}<br />{/if}<span
								class="name-line"
								aria-hidden="true"
								>{#each line as letter (letter.index)}<span class="l-outer"
										><span class="l-inner">{letter.char}</span></span
									>{/each}</span
							>{/each}
					</h1>
					<ul class="focus" aria-label="Focus areas">
						{#each cv.focus as item (item)}<li>{item}</li>{/each}
					</ul>
					<div class="hero-actions">
						<a class="button light" href={sitePath('/projects')}>Explore projects</a>
						<a class="button glass" href={sitePath('/contact')}>Get in touch</a>
						<a class="button glass" href={cv.pdf.href} target="_blank" rel="noopener noreferrer"
							>{cv.pdf.label} ({cv.pdf.note}) <span aria-hidden="true">↗</span></a
						>
					</div>
				</div>
			</div>
			<!-- The scroll cue: a chevron flying down at the foot of the first
			     screen, so nobody takes the hero for the whole page. A real link
			     (after the buttons in the tab order) that skips the hero to the
			     tab bar, so it serves touch and keyboard alike, not only as a
			     hint; it fades out with the first scroll and leaves the tab
			     order once gone. -->
			<a
				class="scroll-cue"
				href="#portfolio"
				aria-label="Scroll to portfolio"
				data-gone={cueGone || undefined}
				onclick={toPortfolio}
			>
				<svg class="cue-glyph" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
					<path class="cue-trail" d="M8 4.5l8 8 8-8" />
					<path class="cue-head" d="M4.5 13l11.5 11.5 11.5-11.5" />
				</svg>
			</a>
		</div>
	</section>

	<!-- data-rail-gate: the pattern rail (PatternRail.svelte) grows in once
	     this line reaches its top, which is where the tab bar sticks under
	     the header, and draws back up when the page goes back above it. -->
	<div
		id="portfolio"
		class="tab-anchor"
		bind:this={tabAnchor}
		aria-hidden="true"
		data-rail-gate
	></div>
	<PrintHeadTabs
		{tabs}
		active={activeTab}
		{tabId}
		{panelId}
		onselect={selectTab}
		rise={heroStatus !== 'fallback'}
	/>

	<!-- Every panel is server-rendered and the inactive ones are hidden, so each
	     tab's content (including the Skills radar and its table) is in the
	     prerendered HTML; the tabs only switch which one is shown. A switch
	     prints the new panel in (PrintHeadTabs), so its heading skips the
	     separate heading print (data-no-print); the first panel's keeps it.
	     The panel left behind fades out in place (.leaving, out of flow). -->
	{#each tabs as tab, index (tab)}
		<div
			id={panelId(tab)}
			class="shell page tab-section"
			class:leaving={leaving === tab}
			style:top={leaving === tab ? `${leaveAt.top}px` : undefined}
			style:left={leaving === tab ? `${leaveAt.left}px` : undefined}
			role="tabpanel"
			tabindex={leaving === tab ? -1 : 0}
			aria-labelledby={tabId(tab)}
			aria-hidden={leaving === tab || undefined}
			inert={leaving === tab}
			hidden={activeTab !== tab && leaving !== tab}
			onanimationend={onPanelAnimationEnd}
		>
			<div class="tab-content">
				<div class="section-heading">
					<div>
						<p class="eyebrow">Portfolio / {tab}</p>
						<h2 data-no-print={index > 0 || undefined}>
							{tab === 'Projects' ? 'Selected projects' : tab}
						</h2>
					</div>
					{#if tab === 'Projects'}
						<a href={sitePath('/projects')}>All {data.counts.projects} projects →</a>
					{:else}
						<a href={sitePath('/about')}>Full profile →</a>
					{/if}
				</div>

				{#if tab === 'Projects'}
					<div class="project-grid">
						{#each data.projects as item (item.slug)}<ContentCard {item} headingLevel={3} />{/each}
					</div>
				{:else if tab === 'Education'}
					<div class="timeline-grid">
						{#each cv.education as entry, index (entry.id)}
							<article class="reveal" style:--reveal-shift={index % 2}>
								<span class="cv-period">{entry.period}</span>
								<h3>{entry.degree}</h3>
								<b>{entry.school}</b>
								{#if entry.note}<p>{entry.note}</p>{/if}
								{#if entry.project}
									<a class="entry-link" href={sitePath(cvProjectPath(entry.project))}
										>View the thesis project →</a
									>
								{/if}
							</article>
						{/each}
					</div>
				{:else if tab === 'Work Experience'}
					<div class="timeline-grid">
						{#each cv.experience as entry, index (entry.id)}
							<article
								class="reveal"
								class:current={entry.current}
								style:--reveal-shift={index % 2}
							>
								{#if entry.current}
									<span class="badge">Current</span>
								{:else}
									<span class="cv-period">{entry.period}</span>
								{/if}
								<h3>{entry.role ?? entry.org}</h3>
								{#if entry.role}<b>{entry.org}</b>{/if}
								<p>{entry.summary}</p>
								{#if entry.project}
									<a class="entry-link" href={sitePath(cvProjectPath(entry.project))}
										>View project →</a
									>
								{/if}
							</article>
						{/each}
					</div>
				{:else}
					<div class="skills-layout">
						<div class="skills-lists">
							<div class="skill-grid">
								{#each Object.entries(cv.skills) as [group, values], index (group)}
									<article class="reveal" style:--reveal-shift={index % 2}>
										<h3 class="surface-title">{group}</h3>
										<ul>
											{#each values as value (value)}<li class="tag-chip md">{value}</li>{/each}
										</ul>
									</article>
								{/each}
							</div>
							<div class="languages">
								<h3 class="surface-title">Languages</h3>
								<ul>
									{#each cv.languages as language (language.name)}
										<li>{language.name} <span class="cv-level">{language.level}</span></li>
									{/each}
								</ul>
							</div>
						</div>
						<SkillsRadar radar={cv.radar} />
					</div>
				{/if}
			</div>
		</div>
	{/each}
</div>

<div class="map-teaser">
	<div class="shell page">
		<GraphView
			graphData={data.graphData}
			compact
			eyebrow="Knowledge map"
			title="How the work connects."
		/>
		<p class="map-caption">
			Projects, DIY, and sport notes, linked to the fields of work they belong to and the
			organisations behind them:
			{countOf(graphCounts.item ?? 0, 'note')}, {countOf(graphCounts.field ?? 0, 'field')} across
			{countOf(graphCounts.domain ?? 0, 'domain')}, and {countOf(
				graphCounts.org ?? 0,
				'organisation'
			)}.
		</p>
	</div>
</div>

<section class="channels">
	<div class="shell page">
		<div class="section-heading">
			<div>
				<p class="eyebrow">Explore</p>
				<h2>Work, making, and movement.</h2>
			</div>
		</div>
		<div class="channel-grid reveal">
			{#each channels as channel (channel.path)}
				<a class="surface tint-quiet" data-section={channel.section} href={sitePath(channel.path)}>
					<span class="index-num">{channel.number}</span>
					<h3>{channel.title}</h3>
					<p>{channel.text}</p>
					<strong class="count">{channel.count}</strong>
					<b aria-hidden="true">↗</b>
				</a>
			{/each}
		</div>
	</div>
</section>

<style>
	.tab-flow {
		--tab-height: 5.5rem;
		/* Deep space, shared by the hero's night and the universe below it. */
		--space-ground: #02080d;
		/* Calm glass for the tab section's surfaces over the universe. */
		--space-glass: color-mix(in srgb, var(--color-bg-raised) 90%, transparent);
		--space-glass-border: color-mix(in srgb, var(--color-heading) 9%, transparent);
		position: relative;
		/* The hero runway's view timeline, for the tab bar beside it
		   (PrintHeadTabs, `rise`) as well as the hero copy inside it. */
		timeline-scope: --hero-runway;
	}
	/* The universe spans the whole flow (hero and tab section) without
	   joining its stacking: it paints in .app's negative layer, below the
	   pattern rail (z-index -1), so the kilim runs down the right edge over
	   space; the hero (isolated, opaque) covers both, and the tab panels
	   paint above everything. */
	.universe-track {
		position: absolute;
		inset: 0;
		z-index: -2;
		pointer-events: none;
	}
	/* One window tall (the large viewport, so a phone's collapsing URL bar
	   never resizes the canvas), stuck to the top while the flow is on
	   screen. The static starfield: three tiled layers of small stars and
	   a faint warm haze, on the hero's night. */
	.universe {
		position: sticky;
		top: 0;
		height: 100vh;
		height: 100lvh;
		overflow: hidden;
		background:
			radial-gradient(1px 1px at 23px 41px, rgb(255 244 228 / 0.75), transparent),
			radial-gradient(1px 1px at 131px 97px, rgb(190 210 255 / 0.6), transparent),
			radial-gradient(1.5px 1.5px at 187px 173px, rgb(255 236 214 / 0.7), transparent),
			radial-gradient(1px 1px at 71px 151px, rgb(255 255 255 / 0.45), transparent),
			radial-gradient(1px 1px at 61px 23px, rgb(255 255 255 / 0.4), transparent),
			radial-gradient(1px 1px at 211px 63px, rgb(255 176 140 / 0.5), transparent),
			radial-gradient(1px 1px at 151px 241px, rgb(255 255 255 / 0.35), transparent),
			radial-gradient(
				ellipse 70% 55% at 78% 30%,
				color-mix(in srgb, var(--accent-coral) 7%, transparent),
				transparent 70%
			),
			var(--space-ground);
		background-size:
			240px 240px,
			240px 240px,
			240px 240px,
			170px 190px,
			290px 260px,
			310px 330px,
			330px 290px,
			100% 100%,
			auto;
	}
	.universe :global(canvas) {
		position: absolute;
		inset: 0;
		display: block;
		width: 100%;
		height: 100%;
		opacity: 0;
		transition: opacity 450ms ease;
	}
	[data-hero='ready'] .universe :global(canvas) {
		opacity: 1;
	}
	/* The flow's end melts into the page below instead of a hard edge. */
	.universe-track::after {
		content: '';
		position: absolute;
		right: 0;
		bottom: 0;
		left: 0;
		height: min(14rem, 30vh);
		background: linear-gradient(transparent, var(--color-bg));
	}
	.landing {
		/* The hero's own cool palette over the space photo: name, role list
		   and eyebrow. */
		--hero-fg: #d4e0e6;
		--hero-muted: #9fb0b9;
		--hero-accent: #9cd9f9;
		/* The night behind the photo, shown wherever a drifting layer leaves
		   the hero's box uncovered. */
		--hero-ground: var(--space-ground);
		--hero-pad-top: clamp(6rem, 12vh, 8rem);
		/* The scroll cue's box (a touch target), its gap to the window's
		   foot, and the room the copy leaves for it under the buttons. */
		--cue-size: 3.5rem;
		--cue-gap: var(--space-4);
		--cue-room: calc(var(--cue-size) + 2 * var(--cue-gap) + env(safe-area-inset-bottom, 0px));
		--hero-pad-bottom: max(clamp(2.5rem, 7vh, 5rem), var(--cue-room));
		/* The eternity sign's box (static ornament, WebGL sign and the photo's
		   Helix eye all frame on it, HelixHero.svelte). Wide screens: right of
		   the copy, the ring (0.902 of the box) about 0.6 of the hero's
		   height, the eye's edge on the shell's right edge; --disc-y is in
		   container units because the photo is sized against it in both axes. */
		--sign-size: min(0.66 * 100svh, 40vw);
		--disc-x: calc(var(--shell-left) + var(--shell-width) - 0.55 * var(--sign-size));
		--disc-y: 48cqh;
		/* What the copy column leaves for the sign and its eye. */
		--sign-room: calc(1.09 * var(--sign-size) + var(--space-6));
		/* Night over the scene behind the copy (HelixHero.svelte, .scrim). */
		--scrim:
			linear-gradient(
				90deg,
				color-mix(in srgb, var(--hero-ground) 74%, transparent) 0%,
				color-mix(in srgb, var(--hero-ground) 40%, transparent) 38%,
				transparent 62%
			),
			linear-gradient(
				0deg,
				color-mix(in srgb, var(--hero-ground) 60%, transparent),
				transparent 30%
			);
		/* Where the stage scrolls out over the running scene (no hold), the
		   scrim's bottom edge fades out over this (HelixHero.svelte). */
		--scrim-feather: clamp(5rem, 18vh, 11rem);
		/* How long the stage holds while the scene scrubs (the runway's
		   spacer, only where that motion runs, below). */
		--hold: 100lvh;
		position: relative;
		margin-top: calc(-1 * var(--header-h));
		view-timeline: --hero-runway block;
		/* Scroll depth without the hold: the text drifts with CSS (app.css,
		   .scroll-drift) over the hero's own height, at rest at scroll 0 and
		   done as the hero leaves. */
		--drift-range: 100lvh;
	}
	/* The first screen is the hero alone, at every size: the stage fills the
	   large viewport (a phone's URL bar never resizes it), and its content
	   is laid out in the small one, so nothing hides under that bar. */
	.stage {
		position: relative;
		/* Its own stacking context: the scene's layers and the text never
		   interleave with the header or the tab bar. */
		isolation: isolate;
		min-height: 100vh;
		min-height: 100lvh;
		overflow: hidden;
		background: var(--hero-ground);
		transition: background-color 450ms ease;
	}
	/* With the scene ready, its canvas behind the hero is the ground. */
	[data-hero='ready'] .stage {
		background-color: transparent;
	}
	.hero-inner {
		position: relative;
		z-index: 2;
		display: grid;
		min-height: 100vh;
		min-height: 100svh;
		align-content: center;
		padding: var(--hero-pad-top) 0 var(--hero-pad-bottom);
		/* The nearest layer: leaves a little faster than the page (in place at
		   scroll 0). On wide screens it also fades a little, but only over the
		   last 45% of the range, so the buttons stay fully opaque while the
		   hero still fills most of the screen. */
		--drift-y: calc(-0.14 * var(--drift-range));
		--hero-fade-start: calc(0.55 * var(--drift-range));
		--hero-fade-to: 0.55;
	}
	/* One column left of the sign: eyebrow, name, roles, buttons. A container,
	   so the name is sized to the room it has. */
	.hero-copy {
		max-width: calc(100% - var(--sign-room));
		container-type: inline-size;
	}
	/* The scroll cue (markup above): at the foot of the first screen, laid
	   out from the top in the small viewport, so a phone's URL bar never
	   covers it, centred and clear of the buttons (the copy's bottom padding
	   is --cue-room). A cream chevron and a coral one fly down and fade
	   in turn, over and over; the link itself fades out with the first
	   scroll. Two boxes, so the loop (the glyph) and the scroll fade (the
	   link) never share an animation. */
	.scroll-cue {
		position: absolute;
		top: calc(100vh - var(--cue-size) - var(--cue-gap) - env(safe-area-inset-bottom, 0px));
		top: calc(100svh - var(--cue-size) - var(--cue-gap) - env(safe-area-inset-bottom, 0px));
		left: 50%;
		z-index: 3;
		display: grid;
		place-items: center;
		width: var(--cue-size);
		height: var(--cue-size);
		margin-left: calc(-0.5 * var(--cue-size));
		border-radius: var(--radius-full);
		color: var(--color-heading);
		/* A night halo, so it reads over the brightest stars. */
		filter: drop-shadow(0 0 0.4rem var(--hero-ground));
		transition: color var(--duration-fast) ease;
	}
	.scroll-cue:hover {
		color: var(--accent-coral-soft);
		text-decoration: none;
	}
	.scroll-cue:focus-visible {
		outline: 2px solid var(--accent-coral);
		outline-offset: 2px;
	}
	.cue-glyph {
		display: block;
		width: 80%;
		height: 80%;
		overflow: visible;
		fill: none;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.cue-head {
		stroke: currentColor;
		stroke-width: 2.6;
	}
	.cue-trail {
		stroke: var(--accent-coral);
		stroke-width: 2;
		stroke-opacity: 0.75;
	}
	@media (prefers-reduced-motion: no-preference) {
		/* Each chevron flies down and fades, half a flight apart, so one
		   is always in sight. */
		.cue-glyph path {
			animation: cue-fly var(--cue-loop) cubic-bezier(0.45, 0, 0.55, 1) infinite;
		}
		.cue-glyph .cue-trail {
			animation-delay: calc(-0.5 * var(--cue-loop));
		}
		/* Fades with the scroll itself, gone (and out of the tab order) a
		   short way in. */
		@supports (animation-timeline: scroll()) {
			.scroll-cue {
				animation: cue-leave linear both;
				animation-timeline: scroll(root);
				animation-range: 0 var(--cue-leave);
			}
		}
	}
	/* Reduced motion (a still chevron) and engines without scroll
	   timelines: gone as soon as the page moves (cueGone, set by script). */
	@media (prefers-reduced-motion: reduce) {
		.scroll-cue[data-gone] {
			visibility: hidden;
			opacity: 0;
		}
	}
	@supports not (animation-timeline: scroll()) {
		.scroll-cue {
			transition:
				color var(--duration-fast) ease,
				opacity var(--duration-base) ease,
				visibility 0s linear;
		}
		.scroll-cue[data-gone] {
			visibility: hidden;
			opacity: 0;
			transition:
				color var(--duration-fast) ease,
				opacity var(--duration-base) ease,
				visibility 0s linear var(--duration-base);
		}
	}
	/* In the glyph's own units (a 32-unit box). */
	@keyframes cue-fly {
		0% {
			opacity: 0;
			translate: 0 -7px;
		}
		30%,
		62% {
			opacity: 1;
		}
		100% {
			opacity: 0;
			translate: 0 8px;
		}
	}
	@keyframes cue-leave {
		to {
			opacity: 0;
			visibility: hidden;
			translate: 0 var(--space-4);
		}
	}
	@supports (animation-timeline: view()) {
		@media screen and (min-width: 901px) and (prefers-reduced-motion: no-preference) {
			/* Without the hold: a second, opacity-only animation beside the
			   drift (app.css), on the same root scroll timeline; only the name
			   and range lists are set so the timeline and fill from
			   .scroll-drift still apply. */
			.hero-inner {
				animation-name: scroll-drift, hero-fade;
				animation-range:
					0 var(--drift-range),
					var(--hero-fade-start) var(--drift-range);
			}
		}
	}
	/* The hold: where scripts run, motion is welcome, the window is tall
	   enough for the hero to fit it (not a phone on its side), the scene has
	   not failed and the G-code view is off (the same conditions as the tab
	   bar's rise, PrintHeadTabs.svelte), the runway grows by --hold and the
	   stage sticks to the top of the window over it. Over the hold the copy
	   slides up and fades out (hidden at the end, so its links leave the tab
	   order until the page is scrolled back); the scene scrubs over the same
	   hold (motion.js). Its one owner is this CSS. Gated like the bar's
	   rise, so an engine never gets the hold without the rise. */
	@supports (animation-timeline: view()) and (timeline-scope: none) {
		@media screen and (scripting: enabled) and (prefers-reduced-motion: no-preference) and (min-height: 34rem) {
			:global(html:not([data-gcode='on'])) .tab-flow:not([data-hero='fallback']) .landing::after {
				content: '';
				display: block;
				height: var(--hold);
			}
			:global(html:not([data-gcode='on'])) .tab-flow:not([data-hero='fallback']) .stage {
				position: sticky;
				top: 0;
			}
			:global(html:not([data-gcode='on'])) .tab-flow:not([data-hero='fallback']) .hero-inner {
				animation: hero-hold-out ease-in both;
				animation-timeline: --hero-runway;
				animation-range: contain 10% contain 80%;
			}
			/* The scrim (HelixHero.svelte) is night behind the copy: it leaves
			   with it, so when the stage scrolls away its bottom edge draws no
			   line across the scene that runs on behind the tab bar. */
			:global(html:not([data-gcode='on'])) .tab-flow:not([data-hero='fallback']) .stage {
				--scrim-feather: 0px;
			}
			:global(html:not([data-gcode='on']))
				.tab-flow:not([data-hero='fallback'])
				.stage
				:global(.scrim) {
				animation: scrim-out ease-in both;
				animation-timeline: --hero-runway;
				animation-range: contain 10% contain 80%;
			}
			/* Portrait: a shorter hold (--hold below), and the copy leaves
			   over all of it, the sign a little after it as the stage starts
			   to go (scene.js, SIGN_GONE_BY), so the station comes up into
			   the frame as they leave and the rain never has the screen to
			   itself. */
			@media (max-aspect-ratio: 21/20), (max-width: 760px) {
				:global(html:not([data-gcode='on'])) .tab-flow:not([data-hero='fallback']) .hero-inner,
				:global(html:not([data-gcode='on']))
					.tab-flow:not([data-hero='fallback'])
					.stage
					:global(.scrim) {
					animation-range: contain 0% contain 100%;
				}
			}
		}
	}
	@keyframes hero-hold-out {
		to {
			opacity: 0;
			visibility: hidden;
			transform: translate3d(0, -10svh, 0);
		}
	}
	@keyframes scrim-out {
		to {
			opacity: 0;
		}
	}
	@keyframes hero-fade {
		from {
			opacity: 1;
		}
		to {
			opacity: var(--hero-fade-to);
		}
	}
	/* The G-code plate view and print: no cue. */
	:global(html[data-gcode='on']) .scroll-cue {
		display: none;
	}
	@media print {
		.scroll-cue {
			display: none;
		}
	}
	.hero-copy > * {
		animation: rise 650ms var(--ease-out) both;
	}
	.hero-copy > :nth-child(3) {
		animation-delay: 80ms;
	}
	.hero-copy > :nth-child(4) {
		animation-delay: 160ms;
	}
	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(14px);
		}
	}
	/* Only the hero eyebrow takes the hero's blue; section eyebrows below
	   keep the global coral .eyebrow. */
	.hero-copy .eyebrow {
		color: var(--hero-accent);
	}
	/* A soft night halo under the copy, for the scene's brightest moments
	   (the bang's flash, the stars' warp). */
	.hero-copy {
		text-shadow:
			0 0 0.3em var(--hero-ground),
			0 0 0.9em var(--hero-ground);
	}
	h1 {
		margin: 0;
		color: var(--hero-fg);
		font-family: var(--font-body);
		/* As large as the column allows ("Sogomonyan" is about 5.3em), and
		   never taller than a short screen can hold. */
		font-size: max(2.6rem, min(7rem, 18cqi, 13svh));
		font-weight: 700;
		letter-spacing: -0.06em;
		line-height: 0.88;
		/* Only the letters' own box takes the hover; depth for their flight
		   (its origin follows the sign, motion.js). */
		width: fit-content;
		perspective: 900px;
	}
	/* The h1's box is the only hit target: a letter in flight (hover or the
	   hold's burst) never takes the pointer. */
	.name-line,
	.l-outer,
	.l-inner {
		display: inline-block;
		transform-style: preserve-3d;
		pointer-events: none;
	}
	.name-line {
		white-space: nowrap;
	}
	/* The roles as one dot-separated line (a list for assistive tech). */
	.focus {
		margin: var(--space-5) 0 0;
		padding: 0;
		list-style: none;
		color: var(--hero-fg);
		font-size: clamp(0.95rem, 1.3vw, 1.1rem);
		line-height: 1.6;
	}
	.focus li {
		display: inline;
	}
	.focus li + li::before {
		content: ' · ';
		content: ' · ' / '';
		color: var(--hero-muted);
	}
	.hero-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-top: var(--space-6);
		/* Buttons carry their own ground. */
		text-shadow: none;
	}
	.button.light {
		border-color: white;
		background: white;
		color: #101820;
	}
	.button.glass {
		border-color: color-mix(in srgb, var(--hero-fg) 35%, transparent);
		background: color-mix(in srgb, var(--hero-ground) 35%, transparent);
		color: var(--hero-fg);
	}
	/* Portrait and narrow screens: the whole sign above the name, centred
	   under the header; the copy flows below it (its padding reserves the
	   sign's room, so they never overlap) and sits toward the bottom. */
	@media (max-aspect-ratio: 21/20), (max-width: 760px) {
		.landing {
			--sign-gap: clamp(0.5rem, 2svh, 1.5rem);
			--sign-size: min(78vw, 38svh);
			--disc-x: 50%;
			--disc-y: calc(var(--header-h) + var(--sign-gap) + 0.5 * var(--sign-size));
			--sign-room: 0px;
			--photo-cover-y: 0;
			/* The hold, shorter than a whole window: the tab bar follows the
			   runway, so this is how soon the station can come into view
			   once the sign and the copy have left. */
			--hold: 60lvh;
			/* The copy sits at the bottom: a shorter fade keeps its night. */
			--scrim-feather: clamp(2.5rem, 8vh, 4.5rem);
			/* A wider eye than 1.2: the sign's own glow hides a tight one. */
			--eye-scale: 1.65;
			--scrim: linear-gradient(
				0deg,
				color-mix(in srgb, var(--hero-ground) 86%, transparent) 0%,
				color-mix(in srgb, var(--hero-ground) 55%, transparent) 45%,
				transparent 70%
			);
		}
		.hero-inner {
			align-content: end;
			/* The ring is 0.902 of the sign's box. */
			padding: calc(var(--header-h) + var(--sign-gap) + 0.902 * var(--sign-size) + var(--space-3)) 0
				max(clamp(var(--space-8), 7svh, var(--space-9)), var(--cue-room));
		}
		h1 {
			font-size: max(2.6rem, min(5.5rem, 17cqi));
		}
	}
	/* Phones: a smaller sign and tighter spacing, so the hero fits one
	   screen with the URL bar showing. */
	@media (max-width: 600px) {
		.landing {
			--sign-size: min(76vw, 34svh);
			--cue-size: 3rem;
			--cue-gap: var(--space-2);
		}
		.hero-inner {
			padding-bottom: var(--cue-room);
		}
		.hero-copy .eyebrow {
			margin-bottom: var(--space-3);
		}
		h1 {
			font-size: max(2.6rem, min(5.5rem, 15.5cqi));
		}
		.focus {
			margin-top: var(--space-3);
		}
		.hero-actions {
			margin-top: var(--space-4);
		}
	}
	/* Short phones: a smaller sign still, and the scroll cue at the
	   smallest touch target, so the copy and the cue fit the window (the
	   stage holds still at the top, so nothing below it would show). */
	@media (max-width: 600px) and (max-height: 720px) {
		.landing {
			--sign-size: min(72vw, 22svh);
			--cue-size: 2.75rem;
		}
	}
	.tab-anchor {
		height: 0;
		scroll-margin-top: var(--header-h);
	}
	.tab-section[hidden] {
		display: none;
	}
	/* At least the part of the screen below the stuck bar, which is the band
	   PrintHeadTabs prints a new panel into (layer by layer, a JS-only
	   clip-path, so first paint, no JS and reduced motion show it at once). */
	.tab-section {
		position: relative;
		min-height: calc(100vh - var(--header-h) - var(--tab-height));
		min-height: calc(100dvh - var(--header-h) - var(--tab-height));
	}
	/* The panel a printed switch left: out of flow where it was (top and
	   left set inline), fading and sinking under the new one. */
	.tab-section.leaving {
		position: absolute;
		z-index: 0;
		margin: 0;
		pointer-events: none;
		animation: panel-leave var(--print-leave) ease-in both;
	}
	@keyframes panel-leave {
		to {
			opacity: 0;
			translate: 0 0.75rem;
		}
	}
	:global(html[data-gcode='on']) .tab-section.leaving {
		display: none;
	}
	.section-heading {
		display: flex;
		align-items: end;
		justify-content: space-between;
		gap: var(--space-6);
		margin-bottom: var(--space-7);
	}
	.section-heading h2 {
		max-width: 17ch;
		margin: 0;
	}
	.project-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: var(--space-5);
	}
	/* Cards in a row rise in one after another (app.css, .reveal): three
	   columns on wide screens, two on tablets, matching this grid's own
	   breakpoints below. */
	@media (min-width: 901px) {
		.project-grid > :global(:nth-child(3n + 2)) {
			--reveal-shift: 1;
		}
		.project-grid > :global(:nth-child(3n)) {
			--reveal-shift: 2;
		}
	}
	@media (min-width: 621px) and (max-width: 900px) {
		.project-grid > :global(:nth-child(2n)) {
			--reveal-shift: 1;
		}
	}
	.timeline-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-4);
	}
	/* Calm glass over the universe: nearly opaque, no blur (the canvas
	   behind it redraws), no tint. The card radius and ring, with the ring
	   drawn in the glass edge colour. */
	.timeline-grid article,
	.skill-grid article,
	.languages {
		border-radius: var(--radius-card);
		background: var(--space-glass);
		box-shadow:
			0 0 0 1px var(--space-glass-border),
			var(--shadow-drop);
	}
	.timeline-grid article,
	.skill-grid article {
		padding: var(--card-pad);
	}
	.timeline-grid h3 {
		margin: var(--space-4) 0 var(--space-2);
		color: var(--color-heading);
	}
	/* The organisation: the card meta line, as on About. */
	.timeline-grid b {
		color: var(--color-text-muted);
		font-size: var(--card-meta-size);
		font-weight: 500;
	}
	.timeline-grid article {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
	}
	.timeline-grid article.current {
		box-shadow:
			0 0 0 1px color-mix(in srgb, var(--accent) 45%, var(--color-border)),
			var(--shadow-drop);
	}
	.timeline-grid p {
		margin-bottom: 0;
		color: var(--color-text);
		font-size: var(--card-body-size);
		line-height: var(--card-body-leading);
	}
	.entry-link {
		margin-top: auto;
		padding-top: var(--space-4);
		font-size: var(--text-sm);
		font-weight: 700;
	}
	.skills-layout {
		display: grid;
		grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
		align-items: start;
		gap: var(--space-5);
	}
	.skills-lists {
		min-width: 0;
	}
	.skill-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-4);
	}
	.skill-grid ul {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin: var(--space-5) 0 0;
		padding: 0;
		list-style: none;
	}
	.languages {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-4) var(--space-6);
		margin-top: var(--space-4);
		padding: var(--card-pad);
	}
	.languages ul {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-5);
		margin: 0;
		padding: 0;
		list-style: none;
		color: var(--color-text);
	}
	.map-teaser {
		border-top: 1px solid var(--color-border);
	}
	.map-caption {
		max-width: 46rem;
		margin: var(--space-5) 0 0;
		color: var(--color-text-muted);
		font-size: var(--text-sm);
	}
	.channels {
		border-block: 1px solid var(--color-border);
		background: var(--color-bg-sunken);
	}
	/* One card per channel, each tinted toward its section's accent. */
	.channel-grid {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: var(--space-4);
	}
	.channel-grid a {
		position: relative;
		display: flex;
		flex-direction: column;
		min-height: 13rem;
		padding: var(--card-pad);
		color: var(--color-text);
	}
	.channel-grid h3 {
		margin: var(--space-6) 0 var(--space-3);
		color: var(--color-heading);
	}
	.channel-grid p {
		margin: 0;
		color: var(--color-text-muted);
		font-size: var(--card-body-size);
		line-height: var(--card-body-leading);
	}
	.channel-grid .count {
		margin-top: auto;
		padding-top: var(--space-5);
		padding-right: var(--space-5);
		color: var(--color-heading);
		/* Mono meta, untracked like every card meta line, so the longest
		   count stays on one line beside the arrow on desktop (balanced if
		   the four-column grid gets narrower). */
		font: 400 var(--card-meta-size) var(--font-mono);
		font-variant-numeric: tabular-nums;
		text-wrap: balance;
	}
	.channel-grid b {
		position: absolute;
		right: var(--space-5);
		bottom: var(--space-4);
		color: var(--accent);
		line-height: 1;
	}
	@media (max-width: 1040px) {
		.skills-layout {
			grid-template-columns: minmax(0, 1fr);
		}
		.skill-grid {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}
	@media (max-width: 900px) {
		.project-grid,
		.skill-grid {
			grid-template-columns: 1fr 1fr;
		}
		.channel-grid {
			grid-template-columns: 1fr 1fr;
		}
	}
	@media (max-width: 620px) {
		.tab-flow {
			--tab-height: 4.6rem;
		}
		.project-grid,
		.timeline-grid,
		.skill-grid,
		.channel-grid {
			grid-template-columns: 1fr;
		}
		.channel-grid a {
			min-height: 10rem;
		}
		.section-heading {
			align-items: start;
			flex-direction: column;
		}
	}
	/* Over the moving universe, cards rise in without fading, so their glass
	   stays opaque and the text keeps its contrast throughout (app.css,
	   .reveal). */
	.tab-flow :global(.reveal) {
		animation-name: reveal-rise-solid;
	}
	@keyframes -global-reveal-rise-solid {
		from {
			translate: 0 2.25rem;
			scale: 0.97;
		}
	}
</style>
