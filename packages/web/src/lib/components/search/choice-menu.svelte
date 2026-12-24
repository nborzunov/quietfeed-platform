<script lang="ts">
	import { DropdownMenu } from 'bits-ui'
	import { CaretDownIcon, CheckIcon } from 'phosphor-svelte'
	import { menuClass, menuItemClass } from '#lib/reader/styles.ts'

	/** One choice of a few, such as the Source or the order of the results: the button names the current one. */
	let {
		label,
		value,
		options,
		align = 'start',
		onChange,
	}: {
		label: string
		value: string
		options: { value: string; label: string }[]
		align?: 'start' | 'end'
		onChange: (value: string) => void
	} = $props()
	let current = $derived(
		options.find((option) => option.value === value)?.label ?? label,
	)
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger
		class="inline-flex min-h-10 min-w-0 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-muted transition-colors hover:bg-hover hover:text-ink"
		aria-label="{label}: {current}"
	>
		<span class="truncate">{current}</span>
		<CaretDownIcon size={14} class="shrink-0" aria-hidden="true" />
	</DropdownMenu.Trigger>
	<DropdownMenu.Portal>
		<DropdownMenu.Content
			class="{menuClass} max-h-80 overflow-y-auto"
			{align}
			sideOffset={6}
		>
			<DropdownMenu.Group>
				<DropdownMenu.GroupHeading
					class="px-3 pt-2 pb-1 text-xs font-semibold text-faint"
				>
					{label}
				</DropdownMenu.GroupHeading>
				<DropdownMenu.RadioGroup {value} onValueChange={onChange}>
					{#each options as option (option.value)}
						<DropdownMenu.RadioItem
							value={option.value}
							class="{menuItemClass} justify-between"
						>
							<span class="min-w-0 truncate">{option.label}</span>
							<span class="size-4 shrink-0 text-accent">
								{#if option.value === value}<CheckIcon
										size={16}
										aria-hidden="true"
									/>{/if}
							</span>
						</DropdownMenu.RadioItem>
					{/each}
				</DropdownMenu.RadioGroup>
			</DropdownMenu.Group>
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>
