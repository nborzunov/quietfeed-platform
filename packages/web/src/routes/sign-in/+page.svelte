<script lang="ts">
	import LegalLinks from '#lib/components/legal-links.svelte'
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
	import CenteredPage from '#lib/components/centered-page.svelte'
	import Spinner from '#lib/components/spinner.svelte'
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

<CenteredPage
	title={$signIn.phase === 'code' && !data.account
		? m.checkYourEmail
		: m.signIn}
>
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
					aria-invalid={$signIn.error}
					aria-describedby={$signIn.error ? 'sign-in-error' : undefined}
					class={fieldClass}
					value={$signIn.email}
					oninput={(event) => signIn.setEmail(event.currentTarget.value)}
					type="email"
					autocomplete="email"
					required
					disabled={$signIn.busy}
				/>
			</label>
			{#if $signIn.error}
				<p
					id="sign-in-error"
					class="text-sm leading-relaxed text-accent"
					role="alert"
				>
					{$signIn.message}
				</p>
			{/if}
			<button class="{primaryButtonClass} mt-3 w-full" disabled={$signIn.busy}>
				{#if $signIn.busy}<Spinner />{/if}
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
					aria-invalid={$signIn.error}
					aria-describedby={$signIn.error ? 'sign-in-error' : undefined}
					class="{fieldClass} text-center font-mono text-xl tracking-[0.3em]"
					value={$signIn.code}
					oninput={(event) => {
						signIn.setCode(event.currentTarget.value)
						// A key the code ignores (a letter) must not stay in the field.
						event.currentTarget.value = $signIn.code
					}}
					inputmode="numeric"
					autocomplete="one-time-code"
					required
					disabled={$signIn.busy}
				/>
			</label>
			{#if $signIn.error}
				<p
					id="sign-in-error"
					class="text-sm leading-relaxed text-accent"
					role="alert"
				>
					{$signIn.message}
				</p>
			{/if}
			<button class="{primaryButtonClass} mt-3 w-full" disabled={$signIn.busy}>
				{#if $signIn.busy}<Spinner />{/if}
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

	{#if $signIn.message && !$signIn.error}
		<p class="mt-4 text-sm leading-relaxed text-muted" role="status">
			{$signIn.message}
		</p>
	{/if}
	<LegalLinks />
</CenteredPage>
