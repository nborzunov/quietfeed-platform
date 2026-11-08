<script lang="ts">
	import { onMount } from 'svelte';

	type Account = {
		id: string;
		email: string;
	};

	let email = $state('');
	let code = $state('');
	let phase = $state<'email' | 'code'>('email');
	let message = $state('');
	let pending = $state(false);
	let status = $state<'loading' | 'ready'>('loading');
	let account = $state<Account | null>(null);

	onMount(() => {
		void loadAccount();
	});

	async function loadAccount() {
		try {
			const response = await fetch('/auth/me', { credentials: 'include' });
			if (!response.ok) {
				account = null;
				return;
			}
			account = await response.json();
		} catch {
			account = null;
			message = 'The API is not running';
		} finally {
			status = 'ready';
		}
	}

	async function sendCode() {
		message = '';
		pending = true;
		try {
			const response = await fetch('/auth/sign-in/request', {
				method: 'POST',
				credentials: 'include',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ email })
			});
			const body = (await response.json().catch(() => null)) as { message?: string } | null;
			if (!response.ok) {
				message = body?.message ?? 'Could not send a code';
				return;
			}
			phase = 'code';
			message = 'Check your email for a six-digit code. Locally, it is printed in the API log.';
		} catch {
			message = 'The API is not running';
		} finally {
			pending = false;
		}
	}

	async function verifyCode(event: SubmitEvent) {
		event.preventDefault();
		message = '';
		pending = true;
		try {
			const response = await fetch('/auth/sign-in/verify', {
				method: 'POST',
				credentials: 'include',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ email, code: code.trim() })
			});
			const body = (await response.json().catch(() => null)) as (Account & { message?: string }) | null;
			if (!response.ok || !body?.id || !body.email) {
				message = body?.message ?? 'That code is invalid or expired';
				return;
			}
			account = { id: body.id, email: body.email };
			code = '';
			message = '';
		} catch {
			message = 'The API is not running';
		} finally {
			pending = false;
		}
	}

	async function signOut() {
		pending = true;
		try {
			await fetch('/auth/sign-out', { method: 'POST', credentials: 'include' });
			account = null;
			phase = 'email';
			code = '';
			message = '';
		} catch {
			message = 'The API is not running';
		} finally {
			pending = false;
		}
	}

	function requestCode(event: SubmitEvent) {
		event.preventDefault();
		void sendCode();
	}
</script>

<main class="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-6 py-12">
	<p><a href="/">Home</a></p>
	<h1 class="text-2xl font-semibold">Sign in</h1>

	{#if status === 'loading'}
		<p>Checking your session.</p>
	{:else if account}
		<p>Signed in as {account.email}</p>
		<p class="break-all text-sm">User id {account.id}</p>
		<button class="rounded border px-3 py-2" type="button" disabled={pending} onclick={signOut}>
			Sign out
		</button>
	{:else if phase === 'email'}
		<form class="grid gap-4" onsubmit={requestCode}>
			<label class="grid gap-1 text-sm">
				Email
				<input
					bind:value={email}
					type="email"
					autocomplete="email"
					required
					disabled={pending}
				/>
			</label>
			<button class="rounded border px-3 py-2" disabled={pending}>Send code</button>
		</form>
	{:else}
		<form class="grid gap-4" onsubmit={verifyCode}>
			<label class="grid gap-1 text-sm">
				Code for {email}
				<input
					bind:value={code}
					inputmode="numeric"
					autocomplete="one-time-code"
					maxlength="6"
					required
					disabled={pending}
				/>
			</label>
			<button class="rounded border px-3 py-2" disabled={pending}>Sign in</button>
			<button class="text-sm underline" type="button" disabled={pending} onclick={() => void sendCode()}>
				Resend code
			</button>
		</form>
	{/if}

	{#if message}
		<p role="status">{message}</p>
	{/if}
</main>
