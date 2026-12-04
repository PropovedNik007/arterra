<script>
	// @ts-nocheck -- item shape is normalized by the build-time content loader
	import { sitePath, staticPath } from '#lib/paths.js';
	import {
		itemPath,
		DISCIPLINE_META,
		SECTION_META,
		formatNoteDate,
		showsDate,
		tagLabel
	} from '#lib/design/sections.js';
	import {
		FIELDS,
		DOMAINS,
		FIELD_TAGS,
		displayFields,
		fieldsFor,
		leadDomain
	} from '#lib/graph/taxonomy.js';

	/**
	 * One card, one link: the title link's ::after stretches over the whole card,
	 * so the card is fully clickable without repeating the same destination.
	 */
	let { item, featured = false, headingLevel = 2 } = $props();

	let href = $derived(sitePath(itemPath(item)));
	let discipline = $derived(
		item.section === 'sport' && item.discipline ? DISCIPLINE_META[item.discipline] : null
	);
	// Curated order first, so a card leads with the note's defining fields.
	let fieldIds = $derived(displayFields(item.slug, item.fields ?? fieldsFor(item)));
	let fields = $derived(
		fieldIds
			.map((id) => FIELDS.find((field) => field.id === id))
			.filter(Boolean)
			.slice(0, 3)
	);
	let tools = $derived(
		item.tags.filter((tag) => !FIELD_TAGS.has(String(tag).toLowerCase())).slice(0, 3)
	);
	let kicker = $derived.by(() => {
		if (discipline) return `${discipline.icon} ${discipline.label}`;
		if (item.section === 'projects') {
			const domain = DOMAINS.find((candidate) => candidate.id === leadDomain(fieldIds));
			return domain?.label ?? SECTION_META.projects.label;
		}
		return SECTION_META[item.section]?.label ?? item.section;
	});
	let dated = $derived(showsDate(item.section) && Boolean(item.date));
	// A featured card without a cover becomes a text-led card instead of an empty panel.
	let lead = $derived(featured && !item.cover);
	let cta = $derived(item.section === 'projects' ? 'Read case study' : 'Read note');
</script>

<article
	class:featured
	class:lead
	class="card surface tint interactive reveal drift-scope"
	data-section={item.section}
>
	{#if !lead}
		<div class="cover">
			{#if item.cover}
				<img
					class="drift-media"
					src={staticPath(item.cover)}
					alt=""
					loading="lazy"
					decoding="async"
				/>
			{:else}
				<div class="cover-fallback" aria-hidden="true">
					<span>{discipline?.icon ?? (item.section === 'diy' ? '✦' : '↗')}</span>
				</div>
			{/if}
		</div>
	{/if}
	<div class="body">
		<div class="surface-head">
			<span class="surface-title" class:no-dot={Boolean(discipline)}>{kicker}</span>
			{#if item.externalLink && item.externalLive}
				<span class="live"
					>Live<span class="visually-hidden"> site available</span><span aria-hidden="true">↗</span
					></span
				>
			{/if}
			{#if dated}
				<time class="surface-meta" datetime={item.date}>{formatNoteDate(item.date)}</time>
			{/if}
		</div>
		<svelte:element this={`h${headingLevel}`} class="title">
			<a class="stretched" {href}>{item.title}</a>
		</svelte:element>
		<p class="excerpt">{item.excerpt}</p>
		{#if fields.length || tools.length}
			<ul class="chips" aria-label="Fields and tools">
				{#each fields as field (field.id)}<li class="tag-chip field">{field.label}</li>{/each}
				{#each tools as tag (tag)}<li class="tag-chip">{tagLabel(tag)}</li>{/each}
			</ul>
		{/if}
		<span class="read" aria-hidden="true">{cta} <span>→</span></span>
	</div>
</article>

<style>
	.card {
		position: relative;
		display: flex;
		min-width: 0;
		flex-direction: column;
		overflow: hidden;
	}
	/* Surface, tint, ring and hover lift come from app.css (.surface.tint
	   .interactive). The lift uses `transform`, the scroll reveal (.reveal)
	   the individual `translate` and `scale`, so the two compose. */
	.cover {
		aspect-ratio: 16 / 9;
		overflow: hidden;
		background: var(--color-bg-sunken);
	}
	.cover img,
	.cover-fallback {
		width: 100%;
		height: 100%;
	}
	.cover img {
		display: block;
		object-fit: cover;
		filter: saturate(0.75) contrast(1.04);
		/* A slow push-in on hover and keyboard focus. `transform` composes with
		   the scroll drift (app.css, .drift-media), which moves the individual
		   `translate` and `scale` properties inside the frame. */
		transition:
			transform 1.1s var(--ease-out),
			filter 300ms ease;
	}
	.card:hover .cover img,
	.card:focus-within .cover img {
		transform: scale(1.06);
		filter: saturate(0.95) contrast(1.04);
	}
	.cover-fallback {
		display: grid;
		place-items: center;
		background:
			radial-gradient(
				circle at 25% 15%,
				color-mix(in srgb, var(--accent) 40%, transparent),
				transparent 45%
			),
			linear-gradient(145deg, var(--color-bg-elevated), var(--color-bg-sunken));
	}
	.cover-fallback span {
		color: var(--accent);
		font-family: var(--font-body);
		font-size: var(--text-4xl);
	}
	.body {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
		padding: var(--card-pad);
	}
	/* Header row (app.css .surface-head): the kicker as the small title
	   (a discipline kicker leads with its icon, so no dot), then the Live
	   pill and the date chip on the right. */
	.live {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.12rem 0.55rem;
		border: 1px solid color-mix(in srgb, var(--accent) 50%, transparent);
		border-radius: var(--radius-full);
		color: var(--color-heading);
		font: var(--weight-heading) var(--card-meta-size) / 1.3 var(--font-body);
	}
	.title {
		margin: var(--space-2) 0;
		font-size: var(--heading-card);
	}
	.stretched {
		color: var(--color-heading);
	}
	.stretched::after {
		content: '';
		position: absolute;
		inset: 0;
		z-index: 1;
		border-radius: inherit;
	}
	.stretched:hover {
		text-decoration: none;
	}
	@supports selector(:has(*)) {
		.stretched:focus-visible {
			outline: none;
		}
		.card:has(.stretched:focus-visible) {
			outline: 2px solid var(--accent);
			outline-offset: 3px;
		}
	}
	.excerpt {
		display: -webkit-box;
		margin: 0;
		overflow: hidden;
		color: var(--color-text);
		font-size: var(--card-body-size);
		line-height: var(--card-body-leading);
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 4;
		line-clamp: 4;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		margin: var(--space-4) 0 0;
		padding: 0;
		list-style: none;
	}
	/* Lightened toward the heading colour: plain accent on its own tint
	   falls under 4.5:1 for the sport red. */
	.read {
		align-self: flex-start;
		margin-top: auto;
		padding-top: var(--space-4);
		color: color-mix(in srgb, var(--accent) 80%, var(--color-heading));
		font-size: var(--text-sm);
		font-weight: var(--weight-heading);
	}
	.read span {
		display: inline-block;
		transition: transform var(--duration-base) ease;
	}
	.card:hover .read span {
		transform: translateX(4px);
	}
	.featured {
		grid-column: span 2;
	}
	/* One step up from a card title, still below the section h2 above it. */
	.featured .title {
		font-size: var(--heading-card-lg);
	}
	/* The glow layers over the shared tint (--tint-bg, app.css). */
	.card.lead {
		background:
			radial-gradient(
				circle at 100% 0%,
				color-mix(in srgb, var(--accent) 22%, transparent),
				transparent 55%
			),
			var(--tint-bg);
	}
	.lead .body {
		padding: var(--card-pad-lg);
	}
	.lead .excerpt {
		max-width: 42rem;
		font-size: var(--text-md);
	}
	@media (min-width: 761px) {
		.featured:not(.lead) {
			display: grid;
			grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
		}
		.featured .cover {
			aspect-ratio: auto;
			min-height: 100%;
		}
		.featured .body {
			padding: var(--card-pad-lg);
		}
		.featured .excerpt {
			-webkit-line-clamp: 6;
			line-clamp: 6;
		}
	}
	@media (max-width: 600px) {
		.featured {
			grid-column: auto;
		}
	}
</style>
