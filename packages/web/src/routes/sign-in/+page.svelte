<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation'
	import { onDestroy } from 'svelte'
	import { createSignInState } from '#lib/auth/state.ts'
	import {
		fieldClass,
		primaryButtonClass,
		textButtonClass,
	} from '#lib/reader/styles.ts'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
	const signIn = createSignInState({
		onSignedIn: async () => {
			await invalidateAll()
			await goto('/')
		},
	})
	onDestroy(signIn.dispose)
</script>

<svelte:head>
	<title>Sign in</title>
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
			Media crawler
		</a>
		<h1 class="mt-8 text-3xl font-bold leading-tight text-ink">
			{$signIn.phase === 'code' && !data.account
				? 'Check your email'
				: 'Sign in'}
		</h1>
		{#if !data.account}
			<p class="mt-3 text-base leading-relaxed text-muted">
				{#if $signIn.phase === 'email'}
					We’ll email you a sign-in code. No password needed.
				{:else}
					Enter the six-digit code sent to
					<span class="break-words font-semibold text-ink">
						{$signIn.email}
					</span>.
				{/if}
			</p>
		{/if}

		{#if data.account}
			<p class="mt-6 break-words text-base leading-relaxed text-muted">
				Signed in as <span class="font-semibold text-ink">
					{data.account.email}
				</span>
			</p>
			<a href="/" class="{primaryButtonClass} mt-6">
				<span>Go to subscriptions</span>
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
					Email address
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
					<span>{$signIn.busy ? 'Sending code…' : 'Send sign-in code'}</span>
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
					Six-digit code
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
					<span>{$signIn.busy ? 'Signing in…' : 'Sign in'}</span>
				</button>
				<div class="flex flex-wrap items-center justify-between gap-x-4">
					<button
						type="button"
						class={textButtonClass}
						disabled={$signIn.busy}
						onclick={signIn.changeEmail}
					>
						Change email
					</button>
					<button
						type="button"
						class={textButtonClass}
						disabled={$signIn.busy}
						onclick={() => void signIn.sendCode()}
					>
						Resend code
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
