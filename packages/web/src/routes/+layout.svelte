<script lang="ts">
	import { invalidateAll } from '$app/navigation'
	import { errorMessage, signOut } from '#lib/api.ts'
	import favicon from '#lib/assets/favicon.svg'
	import type { LayoutProps } from './$types'
	import './layout.css'

	let { data, children }: LayoutProps = $props()
	let busy = $state(false)
	let message = $state('')

	async function onSignOut() {
		busy = true
		message = ''
		try {
			await signOut()
			await invalidateAll()
		} catch (error) {
			message = errorMessage(error)
		} finally {
			busy = false
		}
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<header class="flex items-center justify-between gap-4 border-b px-4 py-3">
	<a href="/">Timeline</a>
	{#if data.account}
		<span class="text-sm">{data.account.email}</span>
		<button class="rounded border px-3 py-2" type="button" disabled={busy} onclick={onSignOut}>
			Sign out
		</button>
	{:else}
		<a href="/sign-in">Sign in</a>
	{/if}
</header>

{#if data.apiDown}
	<p class="px-4 py-3" role="status">The API is not running.</p>
{/if}
{#if message}
	<p class="px-4 py-3" role="status">{message}</p>
{/if}

<main class="mx-auto grid max-w-2xl gap-6 px-4 py-6">
	{@render children()}
</main>
