<script lang="ts">
	import { messages as m } from '#lib/i18n/en.ts'
	import { goto } from '$app/navigation'
	import { onDestroy } from 'svelte'
	import { createSignInState } from '#lib/auth/state.ts'
	import { sessionEnded } from '#lib/auth/session.ts'
	import { page } from '$app/state'
	import {
		fieldClass,
		primaryButtonClass,
		textButtonClass,
	} from '#lib/reader/styles.ts'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
	const signIn = createSignInState({
		// One navigation reloads the account with the reader's data, so the form
		// stays busy until Subscriptions render; reloading the account first would
		// flash this page's signed-in summary while the reader loads.
		onSignedIn: () => goto('/', { refreshAll: true }),
	})
	onDestroy(signIn.dispose)
</script>

<svelte:head>
	<title>{m.signIn}</title>
</svelte:head>

<main
	id="reader"
	tabindex="-1"
	class="grid min-h-[100dvh] place-items-center bg-canvas px-4 py-8 outline-none sm:px-6"
>
	<section class="w-full max-w-sm">
		<a
			href="/"
			class="inline-flex min-h-11 items-center text-base font-semibold text-muted transition-colors duration-(--duration-control) ease-control hover:text-ink"
		>
			{m.mediaCrawler}
		</a>
		<h1 class="mt-8 text-3xl font-bold leading-tight text-ink">
			{$signIn.phase === 'code' && !data.account ? m.checkYourEmail : m.signIn}
		</h1>
		{#if !data.account && $signIn.phase === 'email' && sessionEnded(page.url)}
			<p
				class="mt-4 rounded-xl bg-accent-soft px-3 py-2 text-base text-accent"
				role="status"
			>
				{m.errors.sessionEnded}
			</p>
		{/if}
		{#if !data.account}
			<p class="mt-3 text-base leading-relaxed text-muted">
				{#if $signIn.phase === 'email'}
					{m.signInDescription}
				{:else}
					{m.enterTheSixDigitCodeSentTo}
					<span class="break-words font-semibold text-ink">
						{$signIn.email}
					</span>.
				{/if}
			</p>
		{/if}

		{#if data.account}
			<p class="mt-6 break-words text-base leading-relaxed text-muted">
				{m.signedInAs}
				<span class="font-semibold text-ink">
					{data.account.email}
				</span>
			</p>
			<a href="/" class="{primaryButtonClass} mt-6">
				<span>{m.goToSubscriptions}</span>
			</a>
		{:else if $signIn.phase === 'email'}
			<form
				class="mt-8 grid gap-3"
				onsubmit={(event) => {
					event.preventDefault()
					void signIn.sendCode()
				}}
			>
				<label class="grid gap-2 text-base font-bold text-ink" for="email">
					{m.emailAddress}
					<input
						id="email"
						class={fieldClass}
						value={$signIn.email}
						oninput={(event) => signIn.setEmail(event.currentTarget.value)}
						type="email"
						autocomplete="email"
						required
						disabled={$signIn.busy}
					/>
				</label>
				<button
					class="{primaryButtonClass} mt-3 w-full"
					disabled={$signIn.busy}
				>
					<span>{$signIn.busy ? m.sendingCode : m.sendSignInCode}</span>
				</button>
			</form>
		{:else}
			<form
				class="mt-8 grid gap-3"
				onsubmit={(event) => {
					event.preventDefault()
					void signIn.verifyCode()
				}}
			>
				<label class="grid gap-2 text-base font-bold text-ink" for="code">
					{m.sixDigitCode}
					<input
						id="code"
						class="{fieldClass} text-center font-mono text-xl tracking-[0.3em]"
						value={$signIn.code}
						oninput={(event) => signIn.setCode(event.currentTarget.value)}
						inputmode="numeric"
						autocomplete="one-time-code"
						maxlength="6"
						required
						disabled={$signIn.busy}
					/>
				</label>
				<button
					class="{primaryButtonClass} mt-3 w-full"
					disabled={$signIn.busy}
				>
					<span>{$signIn.busy ? m.signingIn : m.signIn}</span>
				</button>
				<div class="flex flex-wrap items-center justify-between gap-x-4">
					<button
						type="button"
						class={textButtonClass}
						disabled={$signIn.busy}
						onclick={signIn.changeEmail}
					>
						{m.changeEmail}
					</button>
					<button
						type="button"
						class={textButtonClass}
						disabled={$signIn.busy}
						onclick={() => void signIn.sendCode()}
					>
						{m.resendCode}
					</button>
				</div>
			</form>
		{/if}

		{#if $signIn.message}
			<p class="mt-4 text-sm leading-relaxed text-accent" role="status">
				{$signIn.message}
			</p>
		{/if}
	</section>
</main>
