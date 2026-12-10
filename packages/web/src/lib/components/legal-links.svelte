<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { textButtonClass } from '#lib/reader/styles.ts'
</script>

<nav aria-label={m.legal.label} class="mt-6 flex flex-wrap gap-x-4">
	<a href="/privacy" class={textButtonClass}>{m.legal.privacy.title}</a>
	<a href="/terms" class={textButtonClass}>{m.legal.terms.title}</a>
</nav>
