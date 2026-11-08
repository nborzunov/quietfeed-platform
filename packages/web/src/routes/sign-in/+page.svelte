<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation'
	import { errorMessage, requestSignInCode, verifySignInCode } from '#lib/api.ts'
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
			message = 'Check your email for a six-digit code. Locally, it is printed in the API log.'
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

<h1 class="text-2xl font-semibold">Sign in</h1>

{#if data.account}
	<p>Signed in as {data.account.email}</p>
	<p><a href="/">Go to the timeline</a></p>
{:else if phase === 'email'}
	<form class="grid max-w-sm gap-4" onsubmit={requestCode}>
		<label class="grid gap-1 text-sm">
			Email
			<input bind:value={email} type="email" autocomplete="email" required disabled={busy} />
		</label>
		<button class="rounded border px-3 py-2" disabled={busy}>Send code</button>
	</form>
{:else}
	<form class="grid max-w-sm gap-4" onsubmit={verifyCode}>
		<label class="grid gap-1 text-sm">
			Code for {email}
			<input
				bind:value={code}
				inputmode="numeric"
				autocomplete="one-time-code"
				maxlength="6"
				required
				disabled={busy}
			/>
		</label>
		<button class="rounded border px-3 py-2" disabled={busy}>Sign in</button>
		<button class="text-sm underline" type="button" disabled={busy} onclick={() => void sendCode()}>
			Resend code
		</button>
	</form>
{/if}

{#if message}
	<p role="status">{message}</p>
{/if}
