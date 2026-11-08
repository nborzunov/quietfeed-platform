<script lang="ts">
	import { invalidateAll } from '$app/navigation'
	import {
		errorMessage,
		previewFeed,
		subscribeToSource,
		unsubscribeFromSource,
		type PreviewFeed
	} from '#lib/api.ts'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
	let rawRssLink = $state('')
	let preview = $state<PreviewFeed | null>(null)
	let busy = $state(false)
	let message = $state('')

	function formatWhen(value: string | undefined): string {
		if (!value) return ''
		const date = new Date(value)
		if (Number.isNaN(date.getTime())) return value
		return date.toLocaleString()
	}

	function kindLabel(kind: 'video' | 'podcast' | undefined): string {
		if (kind === 'video') return 'Video'
		if (kind === 'podcast') return 'Podcast'
		return ''
	}

	async function onPreview(event: SubmitEvent) {
		event.preventDefault()
		const account = data.account
		if (!account) return

		busy = true
		message = ''
		try {
			preview = await previewFeed(account.id, rawRssLink)
		} catch (error) {
			preview = null
			message = errorMessage(error)
		} finally {
			busy = false
		}
	}

	async function onSubscribe() {
		const account = data.account
		if (!account) return

		busy = true
		message = ''
		try {
			await subscribeToSource(account.id, rawRssLink)
			rawRssLink = ''
			preview = null
			await invalidateAll()
		} catch (error) {
			message = errorMessage(error)
		} finally {
			busy = false
		}
	}

	async function onUnsubscribe(rssLink: string) {
		const account = data.account
		if (!account) return

		busy = true
		message = ''
		try {
			await unsubscribeFromSource(account.id, rssLink)
			if (preview?.rssLink === rssLink) preview = null
			await invalidateAll()
		} catch (error) {
			message = errorMessage(error)
		} finally {
			busy = false
		}
	}
</script>

<h1 class="text-2xl font-semibold">Timeline</h1>

{#if !data.account}
	<p>Sign in to subscribe and read feeds.</p>
{:else}
	<form class="grid gap-3" onsubmit={onPreview}>
		<label class="grid gap-1 text-sm">
			Feed link
			<input
				bind:value={rawRssLink}
				type="url"
				required
				placeholder="YouTube channel, Spotify show, or RSS"
				disabled={busy}
			/>
		</label>
		<div class="flex gap-2">
			<button class="rounded border px-3 py-2" disabled={busy}>Preview</button>
			<button class="rounded border px-3 py-2" type="button" disabled={busy} onclick={onSubscribe}>
				Subscribe
			</button>
		</div>
	</form>

	{#if message}
		<p role="status">{message}</p>
	{/if}

	{#if preview}
		<section class="grid gap-3">
			<h2 class="text-lg font-medium">{preview.feedTitle ?? preview.rssLink}</h2>
			{#if preview.kind}
				<p class="text-sm">{kindLabel(preview.kind)}</p>
			{/if}
			<p class="break-all text-sm">{preview.rssLink}</p>
			{#if preview.posts.length === 0}
				<p>This feed has no posts.</p>
			{:else}
				<ul class="grid gap-4">
					{#each preview.posts as post (post.postId)}
						<li class="grid gap-1 border-b pb-4">
							<a href={post.link} target="_blank" rel="noreferrer">{post.title}</a>
							{#if post.pubDate}
								<p class="text-sm">{formatWhen(post.pubDate)}</p>
							{/if}
							{#if post.contentSnippet}
								<p class="text-sm">{post.contentSnippet}</p>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/if}

	<section class="grid gap-3">
		<h2 class="text-lg font-medium">Feeds</h2>
		{#if data.error}
			<p role="status">{data.error}</p>
		{:else if data.feeds.length === 0}
			<p>No feeds yet.</p>
		{:else}
			<ul class="grid gap-4">
				{#each data.feeds as feed (feed.rssLink)}
					<li class="grid gap-1 border-b pb-4">
						<a class="font-medium" href="/posts?rss={encodeURIComponent(feed.rssLink)}">
							{feed.feedTitle ?? feed.rssLink}
						</a>
						{#if feed.kind}
							<p class="text-sm">{kindLabel(feed.kind)}</p>
						{/if}
						<p class="text-sm">{feed.postCount} posts</p>
						{#if feed.lastFetchAt}
							<p class="text-sm">{formatWhen(feed.lastFetchAt)}</p>
						{/if}
						<p class="break-all text-sm">{feed.rssLink}</p>
						<button
							class="w-fit rounded border px-3 py-2"
							type="button"
							disabled={busy}
							onclick={() => onUnsubscribe(feed.rssLink)}
						>
							Unsubscribe
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/if}
