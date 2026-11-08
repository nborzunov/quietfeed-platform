<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation'
	import { errorMessage, toggleRead, unsubscribeFromSource } from '#lib/api.ts'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
	let busy = $state(false)
	let message = $state('')

	function formatWhen(value: string | undefined): string {
		if (!value) return ''
		const date = new Date(value)
		if (Number.isNaN(date.getTime())) return value
		return date.toLocaleString()
	}

	async function onToggle(postId: string) {
		const account = data.account
		if (!account) return

		busy = true
		message = ''
		try {
			await toggleRead(account.id, postId)
			await invalidateAll()
		} catch (error) {
			message = errorMessage(error)
		} finally {
			busy = false
		}
	}

	async function onUnsubscribe() {
		const account = data.account
		if (!account || data.rss.length === 0) return

		busy = true
		message = ''
		try {
			await unsubscribeFromSource(account.id, data.rss)
			await goto('/')
		} catch (error) {
			message = errorMessage(error)
			busy = false
		}
	}
</script>

<p><a href="/">Back</a></p>

{#if !data.account}
	<p>Sign in to read a feed.</p>
{:else if data.rss.length === 0}
	<p>Open a feed from the timeline.</p>
{:else}
	<h1 class="break-all text-2xl font-semibold">{data.rss}</h1>

	{#if message}
		<p role="status">{message}</p>
	{/if}

	{#if data.error}
		<p role="status">{data.error}</p>
	{:else}
		{#if data.items.length === 0}
			<p>No posts.</p>
		{:else}
			<ul class="grid gap-4">
				{#each data.items as item (item.postId)}
					<li class="grid gap-1 border-b pb-4">
						<p>{item.title ?? item.postId}</p>
						{#if item.pubDate}
							<p class="text-sm">{formatWhen(item.pubDate)}</p>
						{/if}
						<p class="text-sm">{item.read ? 'Read' : 'Unread'}</p>
						<button
							class="w-fit rounded border px-3 py-2"
							type="button"
							disabled={busy}
							onclick={() => onToggle(item.postId)}
						>
							{item.read ? 'Mark unread' : 'Mark read'}
						</button>
					</li>
				{/each}
			</ul>
		{/if}

		<button class="w-fit rounded border px-3 py-2" type="button" disabled={busy} onclick={onUnsubscribe}>
			Unsubscribe
		</button>
	{/if}
{/if}
