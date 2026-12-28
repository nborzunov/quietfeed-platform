import assert from 'node:assert/strict'
import { test } from 'node:test'
import { messages as m } from './i18n/en.ts'
import { ERROR_CODES } from '../../../api/src/api/errorCodes.ts'
import {
	failureKind,
	failureMessage,
	refreshFailureMessage,
	waitPhrase,
	type ApiFailure,
	type FailureKind,
} from './api-failure.ts'
import {
	ApiError,
	errorMessage,
	getPost,
	forgetAccount,
	loadAccount,
	onAccountChangedElsewhere,
	onSessionExpired,
	readAccount,
	signOut,
	verifySignInCode,
} from './api.ts'

const kinds: Array<[string, ApiFailure, FailureKind, string]> = [
	['offline', { status: 0, code: 'offline' }, 'offline', m.errors.offline],
	[
		'no response',
		{ status: 0, code: 'unreachable' },
		'unreachable',
		m.errors.unreachable,
	],
	[
		'proxy without the API',
		{ status: 502, code: 'unreachable' },
		'unreachable',
		m.errors.unreachable,
	],
	[
		'degraded API',
		{ status: 503, code: 'unavailable' },
		'unavailable',
		m.errors.unavailable,
	],
	[
		'server fault',
		{ status: 500, code: 'internal' },
		'server',
		m.errors.server,
	],
	[
		'rate limited',
		{ status: 429, code: 'rate-limited', retryAfterSeconds: 120 },
		'rate-limited',
		m.errors.rateLimited(m.errors.waitMinutes(2)),
	],
	[
		'session ended',
		{ status: 401, code: 'signed-out' },
		'signed-out',
		m.errors.sessionEnded,
	],
	[
		'another account',
		{ status: 403, code: 'forbidden' },
		'forbidden',
		m.errors.forbidden,
	],
	[
		'unknown route',
		{ status: 404, code: 'not-found' },
		'not-found',
		m.errors.notFound,
	],
	[
		'missing Digest',
		{ status: 404, code: 'digest-not-found' },
		'not-found',
		m.errors.digestNotFound,
	],
	[
		'missing notification',
		{ status: 404, code: 'notification-not-found' },
		'not-found',
		m.errors.notificationNotFound,
	],
	[
		'missing Post',
		{ status: 404, code: 'post-not-found' },
		'not-found',
		m.errors.postNotFound,
	],
	[
		'unfollowed Source',
		{ status: 400, code: 'not-subscribed' },
		'not-found',
		m.errors.notSubscribed,
	],
	[
		'bad link',
		{ status: 400, code: 'invalid-link' },
		'invalid',
		m.errors.invalidLink,
	],
	[
		'not a feed',
		{ status: 422, code: 'not-a-feed' },
		'invalid',
		m.errors.notAFeed,
	],
	[
		'Source down',
		{ status: 422, code: 'source-unavailable' },
		'invalid',
		m.errors.sourceUnavailable,
	],
	[
		'platform switched off',
		{ status: 422, code: 'platform-off' },
		'invalid',
		m.errors.platformOff,
	],
	[
		'already following',
		{ status: 409, code: 'already-subscribed' },
		'invalid',
		m.errors.alreadySubscribed,
	],
	[
		'wrong code',
		{ status: 401, code: 'invalid-code' },
		'invalid',
		m.errors.invalidCode,
	],
	[
		'code requested too soon',
		{ status: 429, code: 'too-soon', retryAfterSeconds: 42 },
		'rate-limited',
		m.errors.codeTooSoon(m.errors.waitSeconds(42)),
	],
	[
		'erasure not confirmed',
		{ status: 400, code: 'not-confirmed' },
		'invalid',
		m.errors.notConfirmed,
	],
	[
		'401 without a code',
		{ status: 401, code: '' },
		'signed-out',
		m.errors.sessionEnded,
	],
	[
		'unknown 4xx',
		{ status: 400, code: 'something-new' },
		'invalid',
		m.errors.invalidRequest,
	],
]

for (const [name, failure, kind, message] of kinds)
	test(`${name} is ${kind} with its own message`, () => {
		assert.equal(failureKind(failure), kind)
		assert.equal(failureMessage(failure), message)
	})

test('no failure message is technical or blank', () => {
	for (const [, failure] of kinds) {
		const message = failureMessage(failure)
		assert.ok(message.length > 0)
		assert.doesNotMatch(
			message,
			/\bAPI\b|\b[45]\d\d\b|\berror\b|\bstatus\b|null|undefined/i,
		)
	}
})

test('wait phrases round up and stay calm', () => {
	assert.equal(waitPhrase(undefined), m.errors.waitMoment)
	assert.equal(waitPhrase(3), m.errors.waitMoment)
	assert.equal(waitPhrase(1.2 * 10), m.errors.waitSeconds(12))
	assert.equal(waitPhrase(61), m.errors.waitMinutes(2))
	assert.equal(waitPhrase(3600), m.errors.waitHours(1))
})

test('refresh failures never show the stored provider text', () => {
	assert.equal(refreshFailureMessage('source-removed'), m.errors.sourceRemoved)
	assert.equal(
		refreshFailureMessage('source-unreachable'),
		m.errors.sourceUnreachable,
	)
	assert.equal(
		refreshFailureMessage('source-unavailable'),
		m.errors.refreshFailed,
	)
	assert.equal(
		refreshFailureMessage('Provider unavailable (503)'),
		m.errors.refreshFailed,
	)
})

const json =
	(status: number, body: unknown, headers: HeadersInit = {}) =>
	async () =>
		new Response(JSON.stringify(body), {
			status,
			headers: { 'content-type': 'application/json', ...headers },
		})

test('requests never show the server message', async () => {
	await assert.rejects(
		getPost(
			'u',
			'https://a.test/feed',
			json(500, { error: 'internal', message: 'relation "users" missing' }),
		),
		(error: ApiError) =>
			error.kind === 'server' && error.message === m.errors.server,
	)
	await assert.rejects(
		getPost('u', 'https://a.test/feed', json(400, { message: 'Raw text' })),
		(error: ApiError) => error.message === m.errors.invalidRequest,
	)
})

test('a failed fetch is unreachable; a 5xx without the API body came from the proxy', async () => {
	await assert.rejects(
		getPost('u', 'x', async () => {
			throw new TypeError('Failed to fetch')
		}),
		(error: ApiError) => error.status === 0 && error.kind === 'unreachable',
	)
	await assert.rejects(
		getPost('u', 'x', async () => new Response('Bad Gateway', { status: 502 })),
		(error: ApiError) => error.kind === 'unreachable',
	)
	await assert.rejects(
		getPost('u', 'x', async () => new Response('<html>', { status: 200 })),
		(error: ApiError) => error.kind === 'unreachable',
	)
})

test('retry-after reaches the message, from the header or the body', async () => {
	await assert.rejects(
		getPost(
			'u',
			'x',
			json(
				429,
				{ error: 'rate-limited', message: 'x' },
				{ 'retry-after': '30' },
			),
		),
		(error: ApiError) =>
			error.retryAfterSeconds === 30 &&
			error.message === m.errors.rateLimited(m.errors.waitSeconds(30)),
	)
	const retryAt = new Date(Date.now() + 10 * 60_000).toISOString()
	await assert.rejects(
		getPost(
			'u',
			'x',
			json(429, { error: 'rate-limited', message: 'x', retryAt }),
		),
		(error: ApiError) =>
			error.message === m.errors.rateLimited(m.errors.waitMinutes(10)),
	)
})

test('a 401 signed-out announces the ended session; a wrong sign-in code does not', async () => {
	let expired = 0
	const off = onSessionExpired(() => expired++)
	try {
		await assert.rejects(
			verifySignInCode(
				'a@b.c',
				'1',
				json(401, { error: 'invalid-code', message: 'x' }),
			),
			(error: ApiError) => error.message === m.errors.invalidCode,
		)
		assert.equal(expired, 0)
		await assert.rejects(
			getPost('u', 'x', json(401, { error: 'signed-out', message: 'x' })),
			(error: ApiError) => error.kind === 'signed-out',
		)
		assert.equal(expired, 1)
	} finally {
		off()
	}
	await getPost(
		'u',
		'x',
		json(401, { error: 'signed-out', message: 'x' }),
	).catch(() => {})
	assert.equal(expired, 1)
})

const noWait = { retryDelayMs: 0 }

test('reading the account tells offline from unreachable from a failing API', async () => {
	assert.deepEqual(
		await readAccount(json(401, { error: 'signed-out' }), noWait),
		{ account: null, connection: null },
	)
	assert.deepEqual(
		await readAccount(async () => new Response('', { status: 502 }), noWait),
		{ account: null, connection: 'unreachable' },
	)
	assert.deepEqual(
		await readAccount(
			json(500, { error: 'internal', message: 'timeout exceeded' }),
			noWait,
		),
		{ account: null, connection: 'unavailable' },
	)
	const failing = async () => {
		throw new TypeError('Failed to fetch')
	}
	assert.equal((await readAccount(failing, noWait)).connection, 'unreachable')
	const online = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
	Object.defineProperty(globalThis, 'navigator', {
		value: { onLine: false },
		configurable: true,
	})
	try {
		assert.equal((await readAccount(failing, noWait)).connection, 'offline')
	} finally {
		if (online) Object.defineProperty(globalThis, 'navigator', online)
	}
})

/** Answers each `/auth/me` request with the next response in turn. */
function sequence(...responses: Array<() => Promise<Response>>) {
	let calls = 0
	const fetchImpl = async () =>
		responses[Math.min(calls++, responses.length - 1)]()
	return Object.assign(fetchImpl, { calls: () => calls })
}

const me = {
	id: 'u1',
	email: 'reader@local.test',
	searchEnabled: false,
	searchText: true,
}
const poolTimeout = json(500, {
	error: 'internal',
	message: 'timeout exceeded when trying to connect',
})

test('a transient 5xx on the account is retried once and never signs the reader out', async () => {
	const recovering = sequence(poolTimeout, json(200, me))
	assert.deepEqual(await readAccount(recovering, noWait), {
		account: me,
		connection: null,
	})
	assert.equal(recovering.calls(), 2)

	const signedOut = sequence(json(401, { error: 'signed-out' }))
	await readAccount(signedOut, noWait)
	assert.equal(signedOut.calls(), 1, 'a 401 is an answer, not a fault')
})

test('the app shell keeps the confirmed account through server and network faults; only a 401 clears it', async () => {
	forgetAccount()
	// Nothing confirmed yet: the shell knows it can't tell, not that you're signed out.
	assert.deepEqual(await loadAccount(poolTimeout, noWait), {
		account: null,
		connection: 'unavailable',
	})

	assert.deepEqual(await loadAccount(json(200, me), noWait), {
		account: me,
		connection: null,
	})
	// A failing API keeps you signed in without a banner; the reader's own loads offer Try again.
	assert.deepEqual(await loadAccount(poolTimeout, noWait), {
		account: me,
		connection: null,
	})
	assert.deepEqual(
		await loadAccount(async () => new Response('', { status: 502 }), noWait),
		{ account: me, connection: 'unreachable' },
	)
	// A real 401 signs out, and later faults no longer bring the account back.
	assert.deepEqual(
		await loadAccount(json(401, { error: 'signed-out' }), noWait),
		{ account: null, connection: null },
	)
	assert.equal((await loadAccount(poolTimeout, noWait)).account, null)
})

test('signing out, or a request answered 401, forgets the confirmed account', async () => {
	forgetAccount()
	await loadAccount(json(200, me), noWait)
	await signOut(json(200, { ok: true }))
	assert.equal((await loadAccount(poolTimeout, noWait)).account, null)

	await loadAccount(json(200, me), noWait)
	await getPost('u1', 'x', json(401, { error: 'signed-out' })).catch(() => {})
	assert.equal((await loadAccount(poolTimeout, noWait)).account, null)
	forgetAccount()
})

test('anything else thrown reads as a server problem, never its own text', () => {
	assert.equal(
		errorMessage(new Error('TypeError: x is undefined')),
		m.errors.server,
	)
})

test('every error code the API answers has its own client copy', () => {
	const generic = new Set([
		'signed-out',
		'forbidden',
		'not-found',
		'invalid-request',
		'rate-limited',
		'unavailable',
		'internal',
	])
	const catalog = new Set<string>()
	const collect = (value: unknown) => {
		if (typeof value === 'string') catalog.add(value)
		else if (value && typeof value === 'object')
			Object.values(value).forEach(collect)
	}
	collect(m.errors)
	for (const code of ERROR_CODES) {
		const failure = { status: 400, code }
		const message = failureMessage(failure)
		assert.ok(message.length > 0, code)
		if (generic.has(code)) continue
		assert.notEqual(
			message,
			failureMessage({ status: 400, code: 'something-new' }),
			`${code} has specific copy in lib/api-failure.ts and en.ts`,
		)
		if (code !== 'too-soon') assert.ok(catalog.has(message), code)
	}
})

test('a 401 without a code also ends the session', async () => {
	let expired = 0
	const off = onSessionExpired(() => expired++)
	try {
		await assert.rejects(
			getPost('u', 'x', async () => new Response('', { status: 401 })),
			(error: ApiError) => error.kind === 'signed-out',
		)
		assert.equal(expired, 1)
	} finally {
		off()
	}
})

test('an account read answered with a 4xx is read per its meaning, never as unavailable', async () => {
	const once = (response: () => Promise<Response>) => sequence(response)
	// Any 401 (with or without a code) and a 403: this session isn't accepted.
	for (const answer of [
		json(401, { error: 'signed-out' }),
		async () => new Response('', { status: 401 }),
		json(403, { error: 'forbidden' }),
	]) {
		const fetchImpl = once(answer)
		assert.deepEqual(await readAccount(fetchImpl, noWait), {
			account: null,
			connection: null,
		})
		assert.equal(fetchImpl.calls(), 1, 'an answer is not retried')
	}
	// 429: the API asks to wait; the wait comes along.
	const limited = once(async () =>
		Response.json(
			{ error: 'rate-limited' },
			{ status: 429, headers: { 'retry-after': '20' } },
		),
	)
	assert.deepEqual(await readAccount(limited, noWait), {
		account: null,
		connection: 'rate-limited',
		retryAfterSeconds: 20,
	})
	assert.equal(limited.calls(), 1)
	// 404 and other 4xx: the API answered but refused to say who you are.
	for (const answer of [
		json(404, { error: 'not-found' }),
		json(400, { error: 'invalid-request' }),
	])
		assert.deepEqual(await readAccount(once(answer), noWait), {
			account: null,
			connection: 'refused',
		})
})

test('the app shell keeps the confirmed account only through network faults and 5xx', async () => {
	forgetAccount()
	await loadAccount(json(200, me), noWait)
	// 429 and other refusals don't confirm the account, so it isn't shown...
	assert.deepEqual(
		await loadAccount(
			async () =>
				Response.json(
					{ error: 'rate-limited' },
					{ status: 429, headers: { 'retry-after': '20' } },
				),
			noWait,
		),
		{ account: null, connection: 'rate-limited', retryAfterSeconds: 20 },
	)
	assert.deepEqual(
		await loadAccount(json(404, { error: 'not-found' }), noWait),
		{ account: null, connection: 'refused' },
	)
	// ...but they don't end the session either.
	assert.deepEqual(await loadAccount(poolTimeout, noWait), {
		account: me,
		connection: null,
	})
	// A 403 or a 401 without a code ends it.
	await loadAccount(json(403, { error: 'forbidden' }), noWait)
	assert.equal((await loadAccount(poolTimeout, noWait)).account, null)
	await loadAccount(json(200, me), noWait)
	await loadAccount(async () => new Response('', { status: 401 }), noWait)
	assert.equal((await loadAccount(poolTimeout, noWait)).account, null)
	forgetAccount()
})

test('an account from an API without global search has it off', async () => {
	forgetAccount()
	const old = { id: 'u1', email: 'reader@local.test' }
	const { account } = await readAccount(async () => Response.json(old))
	assert.deepEqual(account, me)
})

test('a different account replaces the confirmed one at once', async () => {
	forgetAccount()
	const other = {
		id: 'u2',
		email: 'other@local.test',
		searchEnabled: false,
		searchText: true,
	}
	await loadAccount(json(200, me), noWait)
	assert.deepEqual(await loadAccount(json(200, other), noWait), {
		account: other,
		connection: null,
	})
	assert.deepEqual((await loadAccount(poolTimeout, noWait)).account, other)
	forgetAccount()
})

test('signing in or out in another tab forgets the confirmed account here', async () => {
	forgetAccount()
	await loadAccount(json(200, me), noWait)
	const otherTab = new BroadcastChannel('media-crawler-account')
	let changed = 0
	const off = onAccountChangedElsewhere(() => changed++)
	try {
		otherTab.postMessage('changed')
		await new Promise((resolve) => setTimeout(resolve, 20))
		assert.equal(changed, 1)
		// During an outage this tab no longer shows the old account.
		assert.equal((await loadAccount(poolTimeout, noWait)).account, null)

		// And this tab tells the others when it signs in or out.
		const heard: unknown[] = []
		otherTab.onmessage = (event) => heard.push(event.data)
		await verifySignInCode('a@b.c', '123456', json(200, me))
		await signOut(json(200, { ok: true }))
		await new Promise((resolve) => setTimeout(resolve, 20))
		assert.deepEqual(heard, ['changed', 'changed'])
		assert.equal(changed, 1, 'a tab does not hear itself')
	} finally {
		off()
		otherTab.close()
		forgetAccount()
	}
})

test('a stored code of ours reads as ours, whatever status it is shown with', () => {
	for (const [code, copy] of [
		['unavailable', m.errors.unavailable],
		['internal', m.errors.server],
	] as const)
		assert.equal(failureMessage({ status: 422, code }), copy)
})
