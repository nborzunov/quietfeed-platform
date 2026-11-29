<script lang="ts">
	import type { Attachment } from 'svelte/attachments'

	/**
	 * A Topic's name edited in place (Rename, New Topic): the field focus
	 * treatment inside the row. Enter saves, Esc cancels, leaving the field saves.
	 */
	let {
		value = '',
		label,
		disabled = false,
		onSubmit,
		onCancel,
	}: {
		value?: string
		label: string
		disabled?: boolean
		onSubmit: (name: string) => void
		onCancel: () => void
	} = $props()

	let done = false
	const focusOnMount: Attachment<HTMLInputElement> = (input) => {
		input.focus()
		input.select()
	}

	function finish(name: string | null) {
		if (done) return
		done = true
		if (name === null) onCancel()
		else onSubmit(name)
	}
</script>

<input
	{@attach focusOnMount}
	type="text"
	class="h-9 min-w-0 flex-1 rounded-lg border border-accent bg-reader px-2.5 text-sm font-semibold text-ink shadow-none ring-2 ring-accent/25 outline-none"
	aria-label={label}
	maxlength={200}
	{value}
	{disabled}
	data-topic-name-field
	onkeydown={(event) => {
		if (event.key === 'Enter') {
			event.preventDefault()
			finish(event.currentTarget.value)
		} else if (event.key === 'Escape') {
			event.preventDefault()
			event.stopPropagation()
			finish(null)
		}
	}}
	onblur={(event) => finish(event.currentTarget.value)}
/>
