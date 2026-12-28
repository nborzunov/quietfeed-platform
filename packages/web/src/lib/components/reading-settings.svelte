<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import SettingsRow from '#lib/components/settings-row.svelte'
	import {
		READING_FONTS,
		READING_SIZES,
		type ReadingFont,
		type ReadingSize,
	} from '#lib/reader/reading-rule.ts'
	import { fieldClass } from '#lib/reader/styles.ts'

	/** The open Post's font and text size, with a preview in the Post's own styles. */
	let {
		font,
		size,
		onFont,
		onSize,
	}: {
		font: ReadingFont
		size: ReadingSize
		onFont: (font: string) => void
		onSize: (size: string) => void
	} = $props()
</script>

<SettingsRow
	id="reading-font"
	controlId="reading-font"
	title={m.reading.font}
	description={m.reading.description}
>
	<select
		id="reading-font"
		class="{fieldClass} sm:w-52"
		value={font}
		aria-describedby="reading-font-description"
		onchange={(event) => onFont(event.currentTarget.value)}
	>
		{#each READING_FONTS as option (option)}
			<option value={option}>{m.reading.fonts[option]}</option>
		{/each}
	</select>
</SettingsRow>
<SettingsRow id="reading-size" controlId="reading-size" title={m.reading.size}>
	<select
		id="reading-size"
		class="{fieldClass} sm:w-52"
		value={size}
		onchange={(event) => onSize(event.currentTarget.value)}
	>
		{#each READING_SIZES as option (option)}
			<option value={option}>{m.reading.sizes[option]}</option>
		{/each}
	</select>
</SettingsRow>
<section class="p-5" aria-label={m.reading.preview} data-reading-preview>
	<p class="text-sm font-semibold text-muted" aria-hidden="true">
		{m.reading.preview}
	</p>
	<div class="prose max-w-none prose-headings:font-sans">
		<h3>{m.reading.sampleHeading}</h3>
		<p>{m.reading.sampleText}</p>
	</div>
</section>
