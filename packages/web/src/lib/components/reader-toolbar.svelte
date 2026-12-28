<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { DropdownMenu, Popover } from 'bits-ui'
	import {
		ArrowDownIcon,
		CheckIcon,
		FunnelSimpleIcon,
		SlidersHorizontalIcon,
		TreeStructureIcon,
		XIcon,
	} from 'phosphor-svelte'
	import Tip from '#lib/components/tip.svelte'
	import ToggleSwitch from '#lib/components/toggle-switch.svelte'
	import KeyHint from '#lib/components/key-hint.svelte'
	import {
		ORGANIZED_SORT,
		showTopicsChange,
		sortOptions,
		type Filters,
	} from '#lib/reader/filters.ts'
	import type { LengthFilter, ProgressFilter } from '#lib/api.ts'
	import { NEW_POSTS } from '#lib/reader/post-list.ts'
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
		onOrganize,
		organizeDisabled = false,
	}: {
		value: Filters
		onChange: (patch: Partial<Filters>) => void
		scope: 'sources' | 'posts'
		view?: string
		sources?: { value: string; label: string }[]
		/** Subscriptions only: opens the structure dialog from the sort menu, beside Organized list. */
		onOrganize?: () => void
		/** The Topics didn't load, so organizing is paused. */
		organizeDisabled?: boolean
	} = $props()
	let later = $derived(view === 'later')
	let collection = $derived(view === 'favorite' || view === 'later')
	/**
	 * Subscription and Topic lists apply Unread (`listQuery`), and an unread link
	 * (a new-Posts Notification) turns it on, so it needs a control here. New
	 * posts holds unread Posts only; collections show read ones too.
	 */
	let postUnread = $derived(
		scope === 'posts' && view !== NEW_POSTS && !collection,
	)
	let activeCount = $derived(
		scope === 'sources'
			? Number(value.unread)
			: collection
				? Number(value.kind !== 'all') +
					Number(!!value.source) +
					Number(later && !!value.length) +
					Number(later && !!value.progress)
				: Number(value.favorites) +
					Number(postUnread && value.unread) +
					Number(postUnread && !!value.showMuted),
	)
	let sorts = $derived(
		sortOptions(scope, view, { showTopics: value.showTopics }),
	)
	let sortLabel = $derived(
		sorts.find((sort) => sort.value === value.sort)?.label ?? m.sort,
	)
	let fieldLabel = $derived(
		scope === 'sources' ? m.filterSubscriptions : m.filterByTitle,
	)
	const progressHintId = $props.id()
	const selectClass =
		'min-h-11 w-full rounded-xl border border-line bg-reader py-2 pl-3 pr-9 text-sm text-ink focus:border-accent focus:ring-accent/20'
</script>

<div class="@container mt-4 min-w-0">
	<div class="grid min-w-0 gap-2 @lg:grid-cols-[minmax(0,1fr)_auto]">
		<label class="relative block min-w-0">
			<span class="sr-only">
				{fieldLabel}
			</span>
			<FunnelSimpleIcon
				class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint"
				size={17}
				aria-hidden="true"
			/>
			<input
				type="search"
				class="h-10 w-full rounded-xl border border-line/70 bg-sunken/35 pr-3 pl-9 text-sm text-ink shadow-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/15"
				placeholder={fieldLabel}
				value={value.search}
				data-search={scope}
				oninput={(event) => onChange({ search: event.currentTarget.value })}
			/>
		</label>
		<div class="flex min-w-0 items-center justify-between gap-2">
			<Popover.Root>
				<Popover.Trigger
					class="inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-semibold transition-colors hover:bg-hover {activeCount
						? 'text-accent'
						: 'text-muted'}"
					aria-label={scope === 'sources' ? m.filterSources : m.filterPosts}
				>
					<SlidersHorizontalIcon size={16} aria-hidden="true" />
					{m.filters}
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
								{scope === 'sources' ? m.filterSubscriptions : m.filterPosts}
							</h3>
							<Popover.Close
								class={iconButtonClass}
								aria-label={m.closeFilters}
							>
								<XIcon size={16} aria-hidden="true" />
							</Popover.Close>
						</div>
						<div class="grid gap-4">
							{#if scope === 'sources'}
								<ToggleSwitch
									checked={value.unread}
									label={m.unreadOnly}
									size="sm"
									onChange={(unread) => onChange({ unread })}
								/>
								<div class="flex items-center gap-2" data-show-topics>
									<div class="grid min-w-0 flex-1">
										<ToggleSwitch
											checked={value.showTopics}
											label={m.topics.showTopics}
											size="sm"
											onChange={(showTopics) =>
												onChange(showTopicsChange(value, showTopics))}
										/>
									</div>
									<KeyHint action="topics.show" variant="surface" />
								</div>
							{:else if !collection}
								{#if postUnread}
									<ToggleSwitch
										checked={value.unread}
										label={m.unreadOnly}
										size="sm"
										onChange={(unread) => onChange({ unread })}
									/>
								{/if}
								<ToggleSwitch
									checked={value.favorites}
									label={m.favoritesOnly}
									size="sm"
									onChange={(favorites) => onChange({ favorites })}
								/>
								{#if postUnread}
									<!-- New posts holds no muted Post; collections always show theirs. -->
									<ToggleSwitch
										checked={!!value.showMuted}
										label={m.muting.showMuted}
										size="sm"
										onChange={(showMuted) => onChange({ showMuted })}
									/>
								{/if}
							{:else}
								<label class="grid gap-2 text-xs font-semibold text-muted">
									{m.source}<select
										class={selectClass}
										value={value.source}
										onchange={(event) =>
											onChange({ source: event.currentTarget.value })}
									>
										<option value="">
											{m.allSources}
										</option>{#each sources as source (source.value)}<option
												value={source.value}
											>
												{source.label}
											</option>{/each}
									</select>
								</label>
								<label class="grid gap-2 text-xs font-semibold text-muted">
									{m.kind}<select
										class={selectClass}
										value={value.kind}
										onchange={(event) =>
											onChange({ kind: event.currentTarget.value })}
									>
										<option value="all">{m.allKinds}</option><option
											value="posts"
										>
											{m.posts}
										</option><option value="video">{m.video}</option><option
											value="podcast"
										>
											{m.podcast}
										</option>
									</select>
								</label>
								{#if later}
									<label class="grid gap-2 text-xs font-semibold text-muted">
										{m.lengthFilter}<select
											class={selectClass}
											value={value.length ?? ''}
											onchange={(event) =>
												onChange({
													length: (event.currentTarget.value || undefined) as
														LengthFilter | undefined,
												})}
										>
											<option value="">
												{m.anyLength}
											</option>{#each Object.entries(m.lengths) as [length, label] (length)}<option
													value={length}
												>
													{label}
												</option>{/each}
										</select>
									</label>
									<label class="grid gap-2 text-xs font-semibold text-muted">
										{m.progressFilter}<select
											class={selectClass}
											value={value.progress ?? ''}
											aria-describedby={progressHintId}
											onchange={(event) =>
												onChange({
													progress: (event.currentTarget.value || undefined) as
														ProgressFilter | undefined,
												})}
										>
											<option value="">
												{m.anyProgress}
											</option>{#each Object.entries(m.progresses) as [progress, label] (progress)}<option
													value={progress}
												>
													{label}
												</option>{/each}
										</select>
										<span class="font-medium" id={progressHintId}>
											{m.progressHint}
										</span>
									</label>
								{/if}
							{/if}
							{#if activeCount}<button
									class="min-h-10 border-t border-line pt-3 text-left text-sm font-semibold text-accent"
									onclick={() =>
										onChange(
											scope === 'sources'
												? { unread: false }
												: {
														favorites: false,
														kind: 'all',
														source: '',
														length: undefined,
														progress: undefined,
														...(postUnread
															? { unread: false, showMuted: false }
															: {}),
													},
										)}
								>
									{m.clearFilters}
								</button>{/if}
						</div>
					</Popover.Content>
				</Popover.Portal>
			</Popover.Root>
			<DropdownMenu.Root>
				<Tip content={sortLabel} side="bottom">
					{#snippet trigger({ props })}<DropdownMenu.Trigger
							{...props}
							class="inline-flex min-h-10 min-w-0 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-muted transition-colors hover:bg-hover hover:text-ink"
							aria-label={scope === 'sources' ? m.sortSources : m.sortPosts}
						>
							<span class="truncate">
								{sortLabel}
							</span><ArrowDownIcon
								size={14}
								class="shrink-0"
								aria-hidden="true"
							/>
						</DropdownMenu.Trigger>{/snippet}
				</Tip>
				<DropdownMenu.Portal>
					<DropdownMenu.Content
						class="{menuClass} max-h-80 overflow-y-auto"
						align="end"
						sideOffset={6}
					>
						<DropdownMenu.Group>
							<DropdownMenu.GroupHeading
								class="px-3 pt-2 pb-1 text-xs font-semibold text-faint"
							>
								{m.sortBy}
							</DropdownMenu.GroupHeading>
							<DropdownMenu.RadioGroup
								value={value.sort}
								onValueChange={(sort) => onChange({ sort })}
							>
								{#each sorts as sort (sort.value)}<DropdownMenu.RadioItem
										value={sort.value}
										disabled={sort.disabled}
										class="{menuItemClass} justify-between"
									>
										<span class="grid">
											<span>{sort.label}</span>
											{#if sort.description}<span
													class="text-xs font-medium text-muted"
												>
													{sort.description}
												</span>{/if}
										</span><span class="size-4 shrink-0 text-accent">
											{#if value.sort === sort.value}<CheckIcon
													size={16}
													aria-hidden="true"
												/>{/if}
										</span>
									</DropdownMenu.RadioItem>{#if sort.value === ORGANIZED_SORT}
										<!-- Organize… sits with the order it edits, at the top where the menu never scrolls it away. -->
										{#if onOrganize}<DropdownMenu.Item
												class={menuItemClass}
												disabled={organizeDisabled}
												onSelect={onOrganize}
												data-organize
											>
												<TreeStructureIcon size={18} aria-hidden="true" />
												<span class="flex-1">{m.topics.organizeItem}</span>
												<KeyHint action="topics.organize" variant="surface" />
											</DropdownMenu.Item>{/if}<DropdownMenu.Separator
											class="my-1 h-px bg-line/70"
										/>{/if}{/each}
							</DropdownMenu.RadioGroup>
						</DropdownMenu.Group>
					</DropdownMenu.Content>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>
		</div>
	</div>
</div>
