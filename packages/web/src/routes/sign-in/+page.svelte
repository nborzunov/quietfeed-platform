<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation'
	import { ArrowRightIcon } from 'phosphor-svelte'
	import { errorMessage, requestSignInCode, verifySignInCode } from '#lib/api.ts'
	import { fieldClass, primaryButtonClass } from '#lib/reader/styles.ts'
	import type { PageProps } from './$types'

	let { data }: PageProps = $props()
	let email = $state('')
	let code = $state('')
	let phase = $state<'email' | 'code'>('email')
	let message = $state('')
	let busy = $state(false)

	async function sendCode() {
		message = ''
		busy = true
		try {
			await requestSignInCode(email)
			phase = 'code'
			message = 'Check your email for a six-digit code.'
		} catch (error) {
			message = errorMessage(error)
		} finally {
			busy = false
		}
	}

	function requestCode(event: SubmitEvent) {
		event.preventDefault()
		void sendCode()
	}

	async function verifyCode(event: SubmitEvent) {
		event.preventDefault()
		message = ''
		busy = true
		try {
			await verifySignInCode(email, code.trim())
			code = ''
			await invalidateAll()
			await goto('/')
		} catch (error) {
			message = errorMessage(error)
			busy = false
		}
	}
</script>

<svelte:head>
	<title>Sign in</title>
</svelte:head>

<main id="reader" tabindex="-1" class="grid min-h-[100dvh] place-items-center bg-canvas px-4 py-8 outline-none sm:px-6">
	<section class="w-full max-w-lg rounded-[2rem] border border-line/70 bg-reader p-1.5 shadow-[0_28px_64px_-42px_rgba(24,24,27,0.3)]">
		<div class="rounded-[calc(2rem-0.375rem)] p-6 sm:p-9">
			<a href="/" class="inline-flex min-h-11 items-center rounded-full px-3 text-base font-bold text-ink transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-hover">
				Media crawler
			</a>
			<p class="mt-8 inline-flex rounded-full bg-accent-soft px-3 py-1 text-xs font-bold uppercase tracking-[0.14em] text-accent">Your reading space</p>
			<h1 class="mt-4 text-3xl font-bold leading-tight text-ink sm:text-4xl">Sign in</h1>
			<p class="mt-3 max-w-[42ch] text-base leading-relaxed text-muted">
				Keep posts, videos and podcasts from your subscriptions in one calm place.
			</p>

			{#if data.account}
				<p class="mt-6 rounded-2xl bg-canvas px-4 py-3 text-base leading-relaxed text-muted">Signed in as <span class="font-semibold text-ink">{data.account.email}</span></p>
				<a href="/" class="{primaryButtonClass} mt-6">
					<span>Go to subscriptions</span>
					<span class="grid size-7 place-items-center rounded-full bg-canvas/10"><ArrowRightIcon size={17} weight="regular" aria-hidden="true" /></span>
				</a>
			{:else if phase === 'email'}
				<form class="mt-7 grid gap-2" onsubmit={requestCode}>
					<label class="grid gap-2 text-base font-bold text-ink" for="email">
						Email address
						<input
							id="email"
							class={fieldClass}
							bind:value={email}
							type="email"
							autocomplete="email"
							required
							disabled={busy}
						/>
					</label>
					<p class="text-sm leading-relaxed text-muted">We’ll email a six-digit sign-in code. No password needed.</p>
					<button class="{primaryButtonClass} mt-3 w-full justify-between" disabled={busy}>
						<span>{busy ? 'Sending code…' : 'Send sign-in code'}</span>
						<span class="grid size-7 place-items-center rounded-full bg-canvas/10 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-0.5">
							<ArrowRightIcon size={17} weight="regular" aria-hidden="true" />
						</span>
					</button>
				</form>
			{:else}
				<form class="mt-7 grid gap-2" onsubmit={verifyCode}>
					<label class="grid gap-2 text-base font-bold text-ink" for="code">
						Code sent to {email}
						<input
							id="code"
							class="{fieldClass} text-center font-mono text-xl tracking-[0.3em]"
							bind:value={code}
							inputmode="numeric"
							autocomplete="one-time-code"
							maxlength="6"
							required
							disabled={busy}
						/>
					</label>
					<p class="text-sm leading-relaxed text-muted">The code expires after a short wait.</p>
					<button class="{primaryButtonClass} mt-3 w-full justify-between" disabled={busy}>
						<span>{busy ? 'Signing in…' : 'Sign in'}</span>
						<span class="grid size-7 place-items-center rounded-full bg-canvas/10 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-0.5">
							<ArrowRightIcon size={17} weight="regular" aria-hidden="true" />
						</span>
					</button>
					<button
						class="mt-2 min-h-11 w-fit rounded-full px-3 text-base font-semibold text-muted transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-hover hover:text-ink disabled:opacity-45"
						type="button"
						disabled={busy}
						onclick={() => void sendCode()}
					>
						Resend code
					</button>
				</form>
			{/if}

			{#if message}
				<p class="mt-4 rounded-2xl bg-accent-soft px-4 py-3 text-base leading-relaxed text-accent" role="status">{message}</p>
			{/if}
		</div>
	</section>
</main>
