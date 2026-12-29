import { expect, test } from './test'
import { readerFixture } from './fixtures.ts'
import { serveAudio } from './audio.ts'
import { m } from '../copy'

test.skip(
	process.env.UI_SERVER !== 'caddy',
	'Requires the built web app behind Caddy',
)

test('Caddy protects the built reader and public pages without CSP violations', async ({
	page,
}) => {
	const violations: string[] = []
	await page.exposeFunction(
		'recordCspViolation',
		(directive: string, uri: string) => {
			violations.push(`${directive}: ${uri}`)
		},
	)
	await page.addInitScript(() => {
		document.addEventListener('securitypolicyviolation', (event) => {
			void (
				window as Window & {
					recordCspViolation?(directive: string, uri: string): Promise<void>
				}
			).recordCspViolation?.(event.effectiveDirective, event.blockedURI)
		})
	})

	await readerFixture(page, { media: {} })
	for (const url of [
		'https://www.youtube-nocookie.com/embed/**',
		'https://open.spotify.com/embed/episode/**',
	]) {
		await page.route(url, (route) =>
			route.fulfill({
				contentType: 'text/html',
				body: '<p>Provider player fixture</p>',
			}),
		)
	}
	const spotifyBundle =
		'https://embed-cdn.spotifycdn.com/_next/static/player-fixture.js'
	await page.route('https://www.youtube.com/iframe_api', (route) =>
		route.fulfill({
			contentType: 'text/javascript',
			body: '/* Provider API fixture */',
		}),
	)
	await page.route('https://open.spotify.com/embed/iframe-api/v1', (route) =>
		route.fulfill({
			contentType: 'text/javascript',
			body: `const script = document.createElement('script');
				script.src = '${spotifyBundle}';
				document.head.append(script);`,
		}),
	)
	await page.route(spotifyBundle, (route) =>
		route.fulfill({
			contentType: 'text/javascript',
			body: `eval("document.documentElement.dataset.spotifyFixture = 'loaded'")`,
		}),
	)
	await page.route(
		(url) => url.pathname === '/api/digests',
		(route) =>
			route.fulfill({ json: { ok: true, digests: [], nextCursor: null } }),
	)
	await page.route('**/api/unsubscribe**', (route) =>
		route.fulfill({ json: { ok: true, purpose: 'digest_email' } }),
	)

	const documents = [
		['/', 'reader'],
		['/?source=&post=bridges', 'video'],
		['/?source=later&post=material', 'podcast'],
		['/settings', m.settings],
		['/sign-in', m.signIn],
		['/digests', m.notifyFeed.digestHistory],
		['/notifications', m.notifyFeed.title],
		['/unsubscribe?token=signed.token', 'unsubscribe'],
		['/privacy', m.legal.privacy.title],
		['/terms', m.legal.terms.title],
	] as const
	for (const [path, target] of documents) {
		const response = await page.goto(path)
		expect(response?.status(), path).toBe(200)
		const headers = response?.headers() ?? {}
		expect(headers).toMatchObject({
			'strict-transport-security': 'max-age=31536000',
			'x-frame-options': 'DENY',
			'x-content-type-options': 'nosniff',
			'referrer-policy': 'strict-origin-when-cross-origin',
			'permissions-policy': 'camera=(), microphone=(), geolocation=()',
		})
		expect(headers['content-security-policy']).toContain(
			"frame-ancestors 'none'",
		)
		expect(
			headers['content-security-policy'].match(/'sha256-[^']+'/g),
		).toHaveLength(2)
		if (target === 'reader') {
			await expect(page.getByRole('region', { name: m.posts })).toBeVisible()
		} else if (target === 'video' || target === 'podcast') {
			await expect(
				page
					.locator('article iframe')
					.contentFrame()
					.getByText('Provider player fixture'),
			).toBeVisible()
		} else {
			const name =
				target === 'unsubscribe' ? m.emailUnsubscribeDigestQuestion : target
			await expect(
				page.getByRole('heading', { name, level: 1, exact: true }),
			).toBeVisible()
		}
		if (target === 'podcast')
			await expect(page.locator('html')).toHaveAttribute(
				'data-spotify-fixture',
				'loaded',
			)
		expect(violations, path).toEqual([])
	}
})

/** Twitch's script makes its player's frame itself. */
const twitchScript = `
window.Twitch = { Player: class {
	constructor(host, { video }) {
		const frame = document.createElement('iframe')
		frame.src = 'https://player.twitch.tv/?video=' + video
		host.appendChild(frame)
	}
	addEventListener() {}
	destroy() {}
} }
`

for (const [video, videoHost, videoScript] of [
	['https://vimeo.com/76979871', 'https://player.vimeo.com/', ''],
	[
		'https://www.twitch.tv/videos/2960555530',
		'https://player.twitch.tv/',
		twitchScript,
	],
] as const)
	test(`Caddy lets ${videoHost}, SoundCloud and Bandcamp players load`, async ({
		page,
	}) => {
		const violations: string[] = []
		page.on('console', (message) => {
			if (/Content Security Policy/.test(message.text()))
				violations.push(message.text())
		})
		await readerFixture(page, {
			media: {},
			mediaLinks: {
				bridges: video,
				material: 'https://soundcloud.com/flume/all-of-the-worlds',
			},
		})
		const scripts: string[] = []
		const hosts = [videoHost, 'https://w.soundcloud.com/']
		for (const host of hosts)
			await page.route(`${host}**`, (route) => {
				if (route.request().resourceType() === 'script') {
					scripts.push(host)
					return route.fulfill({
						contentType: 'text/javascript',
						body: host === videoHost ? videoScript : '',
					})
				}
				return route.fulfill({
					contentType: 'text/html',
					body: '<p>Provider player fixture</p>',
				})
			})
		for (const post of ['bridges', 'material']) {
			const response = await page.goto(`/?source=later&post=${post}`)
			// Bandcamp's player has no script of its own.
			expect(response?.headers()['content-security-policy']).toMatch(
				/frame-src [^;]*https:\/\/bandcamp\.com/,
			)
			await expect(
				page
					.locator('article iframe')
					.contentFrame()
					.getByText('Provider player fixture'),
			).toBeVisible()
		}
		await expect.poll(() => scripts).toEqual(hosts)
		expect(violations).toEqual([])
	})

test('Caddy lets a podcast’s audio play from any host', async ({ page }) => {
	const violations: string[] = []
	page.on('console', (message) => {
		if (/Content Security Policy/.test(message.text()))
			violations.push(message.text())
	})
	const { server } = await readerFixture(page)
	const audioUrl = 'https://audio.example/episode.wav'
	server.posts.find(({ postId }) => postId === 'material')!.audioUrl = audioUrl
	await serveAudio(page, audioUrl, 30)
	await page.goto('/?source=later&post=material')
	await page.getByRole('button', { name: m.audio.play, exact: true }).click()
	await expect
		.poll(() =>
			page
				.locator('audio')
				.evaluate((audio: HTMLAudioElement) => audio.currentTime),
		)
		.toBeGreaterThan(0)
	expect(violations).toEqual([])
})
