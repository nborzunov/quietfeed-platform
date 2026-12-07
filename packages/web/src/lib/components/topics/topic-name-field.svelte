<script lang="ts">
	import type { Attachment } from 'svelte/attachments'
	import { compactFieldClass } from '#lib/reader/styles.ts'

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

	const focusOnMount: Attachment<HTMLInputElement> = (input) => {
		input.focus()
		input.select()
	}

	/**
	 * While a save is on its way nothing else is sent; after a failure the field
	 * stays for another try or Esc. The state ignores a finish once the edit ended.
	 */
	function finish(name: string | null) {
		if (disabled) return
		if (name === null) onCancel()
		else onSubmit(name)
	}
</script>

<input
	{@attach focusOnMount}
	type="text"
	class={compactFieldClass}
	aria-label={label}
	maxlength={200}
	{value}
	readonly={disabled}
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
