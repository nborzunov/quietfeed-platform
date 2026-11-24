import assert from 'node:assert/strict'
import { test } from 'node:test'
import { messages as m } from './i18n/en.ts'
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
	getFeedItems,
	onSessionExpired,
	readAccount,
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
		m.errors.rateLimited('in about 2 minutes'),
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
		m.errors.codeTooSoon('in 42 seconds'),
	],
	[
		'erasure not confirmed',
		{ status: 400, code: 'not-confirmed' },
		'invalid',
		m.errors.notConfirmed,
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
	assert.equal(waitPhrase(undefined), 'in a moment')
	assert.equal(waitPhrase(3), 'in a moment')
	assert.equal(waitPhrase(1.2 * 10), 'in 12 seconds')
	assert.equal(waitPhrase(61), 'in about 2 minutes')
	assert.equal(waitPhrase(3600), 'in about 1 hour')
})

test('refresh failures never show the stored provider text', () => {
	assert.equal(refreshFailureMessage('source-removed'), m.errors.sourceRemoved)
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
		getFeedItems(
			'u',
			'https://a.test/feed',
			json(500, { error: 'internal', message: 'relation "users" missing' }),
		),
		(error: ApiError) =>
			error.kind === 'server' && error.message === m.errors.server,
	)
	await assert.rejects(
		getFeedItems(
			'u',
			'https://a.test/feed',
			json(400, { message: 'Raw text' }),
		),
		(error: ApiError) => error.message === m.errors.invalidRequest,
	)
})

test('a failed fetch is unreachable; a 5xx without the API body came from the proxy', async () => {
	await assert.rejects(
		getFeedItems('u', 'x', async () => {
			throw new TypeError('Failed to fetch')
		}),
		(error: ApiError) => error.status === 0 && error.kind === 'unreachable',
	)
	await assert.rejects(
		getFeedItems(
			'u',
			'x',
			async () => new Response('Bad Gateway', { status: 502 }),
		),
		(error: ApiError) => error.kind === 'unreachable',
	)
	await assert.rejects(
		getFeedItems('u', 'x', async () => new Response('<html>', { status: 200 })),
		(error: ApiError) => error.kind === 'unreachable',
	)
})

test('retry-after reaches the message, from the header or the body', async () => {
	await assert.rejects(
		getFeedItems(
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
			error.message === m.errors.rateLimited('in 30 seconds'),
	)
	const retryAt = new Date(Date.now() + 10 * 60_000).toISOString()
	await assert.rejects(
		getFeedItems(
			'u',
			'x',
			json(429, { error: 'rate-limited', message: 'x', retryAt }),
		),
		(error: ApiError) =>
			error.message === m.errors.rateLimited('in about 10 minutes'),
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
			getFeedItems('u', 'x', json(401, { error: 'signed-out', message: 'x' })),
			(error: ApiError) => error.kind === 'signed-out',
		)
		assert.equal(expired, 1)
	} finally {
		off()
	}
	await getFeedItems(
		'u',
		'x',
		json(401, { error: 'signed-out', message: 'x' }),
	).catch(() => {})
	assert.equal(expired, 1)
})

test('reading the account tells offline from unreachable', async () => {
	assert.deepEqual(await readAccount(json(401, { error: 'signed-out' })), {
		account: null,
		connection: null,
	})
	assert.deepEqual(
		await readAccount(async () => new Response('', { status: 502 })),
		{
			account: null,
			connection: 'unreachable',
		},
	)
	const failing = async () => {
		throw new TypeError('Failed to fetch')
	}
	assert.equal((await readAccount(failing)).connection, 'unreachable')
	const online = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
	Object.defineProperty(globalThis, 'navigator', {
		value: { onLine: false },
		configurable: true,
	})
	try {
		assert.equal((await readAccount(failing)).connection, 'offline')
	} finally {
		if (online) Object.defineProperty(globalThis, 'navigator', online)
	}
})

test('anything else thrown reads as a server problem, never its own text', () => {
	assert.equal(
		errorMessage(new Error('TypeError: x is undefined')),
		m.errors.server,
	)
})
