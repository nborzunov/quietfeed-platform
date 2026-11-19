<script lang="ts">
	import { DropdownMenu, Popover } from 'bits-ui'
	import {
		ArrowDownIcon,
		CheckIcon,
		MagnifyingGlassIcon,
		SlidersHorizontalIcon,
		XIcon,
	} from 'phosphor-svelte'
	import type { Filters } from '#lib/reader/filters.ts'
	import {
		iconButtonClass,
		menuClass,
		menuItemClass,
	} from '#lib/reader/styles.ts'

	let {
		value,
		onChange,
		scope,
		view = '',
		sources = [],
	}: {
		value: Filters
		onChange: (patch: Partial<Filters>) => void
		scope: 'sources' | 'posts'
		view?: string
		sources?: { value: string; label: string }[]
	} = $props()
	let collection = $derived(view === 'favorite' || view === 'later')
	let activeCount = $derived(
		scope === 'sources'
			? Number(value.unread)
			: collection
				? Number(value.kind !== 'all') + Number(!!value.source)
				: Number(value.favorites),
	)
	let sorts = $derived(
		scope === 'sources'
			? [
					{ value: 'publication', label: 'Latest post' },
					{ value: 'alphabetical', label: 'Alphabetical' },
					{ value: 'unread', label: 'Unread count' },
					{ value: 'subscribed', label: 'Recently subscribed' },
				]
			: [
					{ value: 'publication', label: 'Newest publication' },
					...(view === 'favorite'
						? [{ value: 'favorite', label: 'Recently favorited' }]
						: []),
					...(view === 'later'
						? [
								{ value: 'oldest', label: 'Oldest added' },
								{ value: 'newest', label: 'Newest added' },
							]
						: []),
				],
	)
	const selectClass =
		'min-h-11 w-full rounded-xl border border-line bg-reader py-2 pl-3 pr-9 text-sm text-ink focus:border-accent focus:ring-accent/20'
</script>

<div class="@container mt-4 min-w-0">
	<div class="grid min-w-0 gap-2 @lg:grid-cols-[minmax(0,1fr)_auto]">
		<label class="relative block min-w-0">
			<span class="sr-only">
				Search {scope === 'sources' ? 'source' : 'post'} titles
			</span>
			<MagnifyingGlassIcon
				class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint"
				size={17}
				aria-hidden="true"
			/>
			<input
				type="search"
				class="h-10 w-full rounded-xl border border-line/70 bg-sunken/35 pr-3 pl-9 text-sm text-ink shadow-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/15"
				placeholder={scope === 'sources'
					? 'Search subscriptions'
					: 'Search posts'}
				value={value.search}
				oninput={(event) => onChange({ search: event.currentTarget.value })}
			/>
		</label>
		<div class="flex min-w-0 items-center justify-between gap-2">
			<Popover.Root>
				<Popover.Trigger
					class="inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-semibold transition-colors hover:bg-hover {activeCount
						? 'text-accent'
						: 'text-muted'}"
					aria-label="Filter {scope}"
				>
					<SlidersHorizontalIcon size={16} aria-hidden="true" /> Filters
					{#if activeCount}<span
							class="grid size-5 place-items-center rounded-full bg-accent-soft text-xs"
						>
							{activeCount}
						</span>{/if}
				</Popover.Trigger>
				<Popover.Portal>
					<Popover.Content
						class="{menuClass} w-72 p-4"
						align="start"
						sideOffset={6}
					>
						<div class="mb-3 flex items-center justify-between">
							<h3 class="text-sm font-bold text-ink">
								Filter {scope === 'sources' ? 'subscriptions' : 'posts'}
							</h3>
							<Popover.Close class={iconButtonClass} aria-label="Close filters">
								<XIcon size={16} aria-hidden="true" />
							</Popover.Close>
						</div>
						<div class="grid gap-4">
							{#if scope === 'sources'}
								<button
									type="button"
									role="switch"
									aria-checked={value.unread}
									onclick={() => onChange({ unread: !value.unread })}
									class="flex min-h-11 items-center justify-between gap-4 text-sm font-semibold text-ink"
								>
									Unread only
									<span
										class="flex h-6 w-10 items-center rounded-full p-0.5 transition-colors {value.unread
											? 'bg-accent'
											: 'bg-line'}"
										aria-hidden="true"
									>
										<span
											class="size-5 rounded-full bg-reader shadow-sm transition-transform {value.unread
												? 'translate-x-4'
												: ''}"
										></span>
									</span>
								</button>
							{:else if !collection}
								<button
									type="button"
									role="switch"
									aria-checked={value.favorites}
									onclick={() => onChange({ favorites: !value.favorites })}
									class="flex min-h-11 items-center justify-between gap-4 text-sm font-semibold text-ink"
								>
									Favorites only
									<span
										class="flex h-6 w-10 items-center rounded-full p-0.5 transition-colors {value.favorites
											? 'bg-accent'
											: 'bg-line'}"
										aria-hidden="true"
									>
										<span
											class="size-5 rounded-full bg-reader shadow-sm transition-transform {value.favorites
												? 'translate-x-4'
												: ''}"
										></span>
									</span>
								</button>
							{:else}
								<label class="grid gap-2 text-xs font-semibold text-muted">
									Source<select
										class={selectClass}
										value={value.source}
										onchange={(event) =>
											onChange({ source: event.currentTarget.value })}
									>
										<option value="">
											All sources
										</option>{#each sources as source (source.value)}<option
												value={source.value}
											>
												{source.label}
											</option>{/each}
									</select>
								</label>
								<label class="grid gap-2 text-xs font-semibold text-muted">
									Kind<select
										class={selectClass}
										value={value.kind}
										onchange={(event) =>
											onChange({ kind: event.currentTarget.value })}
									>
										<option value="all">All kinds</option><option value="posts">
											Posts
										</option><option value="video">Video</option><option
											value="podcast"
										>
											Podcast
										</option>
									</select>
								</label>
							{/if}
							{#if activeCount}<button
									class="min-h-10 border-t border-line pt-3 text-left text-sm font-semibold text-accent"
									onclick={() =>
										onChange(
											scope === 'sources'
												? { unread: false }
												: { favorites: false, kind: 'all', source: '' },
										)}
								>
									Clear filters
								</button>{/if}
						</div>
					</Popover.Content>
				</Popover.Portal>
			</Popover.Root>
			<DropdownMenu.Root>
				<DropdownMenu.Trigger
					class="inline-flex min-h-10 min-w-0 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-muted transition-colors hover:bg-hover hover:text-ink"
					aria-label="Sort {scope}"
				>
					<span class="truncate">
						{sorts.find((sort) => sort.value === value.sort)?.label ?? 'Sort'}
					</span><ArrowDownIcon size={14} class="shrink-0" aria-hidden="true" />
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<DropdownMenu.Content class={menuClass} align="end" sideOffset={6}>
						<DropdownMenu.Group>
							<DropdownMenu.GroupHeading
								class="px-3 pt-2 pb-1 text-xs font-semibold text-faint"
							>
								Sort by
							</DropdownMenu.GroupHeading>
							<DropdownMenu.RadioGroup
								value={value.sort}
								onValueChange={(sort) => onChange({ sort })}
							>
								{#each sorts as sort (sort.value)}<DropdownMenu.RadioItem
										value={sort.value}
										class="{menuItemClass} justify-between"
									>
										{sort.label}<span class="size-4 text-accent">
											{#if value.sort === sort.value}<CheckIcon
													size={16}
													aria-hidden="true"
												/>{/if}
										</span>
									</DropdownMenu.RadioItem>{/each}
							</DropdownMenu.RadioGroup>
						</DropdownMenu.Group>
					</DropdownMenu.Content>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>
		</div>
	</div>
</div>
