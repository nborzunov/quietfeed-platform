<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { page } from '$app/state'
	import { onDestroy, onMount, untrack } from 'svelte'
	import {
		createUnsubscribeState,
		manageNotificationsHref,
	} from '#lib/unsubscribe/state.ts'
	import {
		primaryButtonClass,
		quietButtonClass,
		textButtonClass,
	} from '#lib/reader/styles.ts'
	import CenteredPage from '#lib/components/centered-page.svelte'

	// The link's token is fixed for this page's lifetime.
	const flow = createUnsubscribeState({
		token: untrack(() => page.url.searchParams.get('token')),
	})
	onMount(() => void flow.load())
	onDestroy(flow.dispose)

	const result = $derived($flow.result)
	const digest = $derived(result?.purpose === 'digest_email')
	const title = $derived(result?.feedTitle)

	const heading = $derived.by(() => {
		if ($flow.phase === 'invalid') return m.emailUnsubscribeInvalid
		if ($flow.phase === 'done')
			return digest
				? m.emailUnsubscribeDigestDone
				: m.emailUnsubscribeSourceDone
		if (!result) return m.emailUnsubscribePageTitle
		if (digest) return m.emailUnsubscribeDigestQuestion
		return title
			? m.emailUnsubscribeSourceQuestion(title)
			: m.emailUnsubscribeThisSourceQuestion
	})

	const description = $derived.by(() => {
		if ($flow.phase === 'invalid') return m.emailUnsubscribeInvalidDescription
		if (!result) return ''
		if ($flow.phase === 'done') {
			if (digest) return m.emailUnsubscribeDigestDoneDescription
			return title
				? m.emailUnsubscribeSourceDoneDescription(title)
				: m.emailUnsubscribeThisSourceDoneDescription
		}
		return digest
			? m.emailUnsubscribeDigestDescription
			: m.emailUnsubscribeSourceDescription
	})
</script>

<svelte:head>
	<title>{m.emailUnsubscribePageTitle}</title>
	<meta name="referrer" content="no-referrer" />
	<meta name="robots" content="noindex" />
</svelte:head>

<CenteredPage title={heading}>
	{#if $flow.phase === 'loading'}
		<p class="mt-3 text-base leading-relaxed text-muted" role="status">
			{m.emailUnsubscribeChecking}
		</p>
	{:else}
		{#if description}
			<p class="mt-3 break-words text-base leading-relaxed text-muted">
				{description}
			</p>
		{/if}

		{#if $flow.phase === 'confirm'}
			<form
				class="mt-8 grid gap-3"
				onsubmit={(event) => {
					event.preventDefault()
					void flow.confirm()
				}}
			>
				<button class="{primaryButtonClass} w-full" disabled={$flow.busy}>
					<span>
						{#if $flow.busy}
							{m.emailUnsubscribeStopping}
						{:else if digest}
							{m.emailUnsubscribeStopDigestEmails}
						{:else}
							{m.emailUnsubscribeStopEmails}
						{/if}
					</span>
				</button>
			</form>
			<a href={manageNotificationsHref} class="{textButtonClass} mt-2">
				{m.emailUnsubscribeManageNotifications}
			</a>
		{/if}

		{#if $flow.phase === 'error'}
			<button
				type="button"
				class="{primaryButtonClass} mt-8 w-full"
				disabled={$flow.busy}
				onclick={() => void flow.retry()}
			>
				<span>{$flow.busy ? m.retrying : m.retry}</span>
			</button>
		{/if}

		{#if $flow.phase === 'done'}
			<p class="mt-3 text-base leading-relaxed text-muted">
				{m.emailUnsubscribeChangeLater}
			</p>
		{/if}

		{#if $flow.phase === 'done' || $flow.phase === 'invalid'}
			<a href={manageNotificationsHref} class="{quietButtonClass} mt-8">
				<span>{m.emailUnsubscribeManageNotifications}</span>
			</a>
		{/if}
	{/if}

	{#if $flow.message}
		<p class="mt-4 text-sm leading-relaxed text-accent" role="status">
			{$flow.message}
		</p>
	{/if}
</CenteredPage>
