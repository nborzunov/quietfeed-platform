import { test, expect, type Page } from './test'
import { readerFixture } from './fixtures'
import { inOrder, m } from '../copy'

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 0) < 768
const posts = (page: Page) => page.getByRole('region', { name: m.posts })
const rowItem = (page: Page, title: string) =>
	posts(page).locator('li', {
		has: page.getByRole('link', { name: m.openPost(title), exact: true }),
	})
const row = (page: Page, title: string) =>
	posts(page).getByRole('link', { name: m.openPost(title), exact: true })

const video = 'What keeps a bridge standing?'
const podcast = 'A conversation about making'
const article = 'The quiet craft of maintaining software'
const videoUrl = '/?source=&post=bridges'

/**
 * A stand-in for the YouTube IFrame API: one player whose time the test sets
 * (`window.__player.time = …`) and whose state the API calls change. It starts
 * at the embed's `start` parameter, like YouTube.
 */
const youtubeStub = `
window.YT = {
	Player: class {
		constructor(iframe, options) {
			const start = Number(new URL(iframe.src).searchParams.get('start') || 0)
			this.time = start
			this.state = -1
			this.events = options.events
			window.__player = this
			setTimeout(() => this.events.onReady && this.events.onReady({ target: this }))
		}
		getCurrentTime() { return this.time }
		getDuration() { return 1000 }
		getPlayerState() { return this.state }
		playVideo() { this.state = 1; this.events.onStateChange({ data: 1 }) }
		pauseVideo() { this.state = 2; this.events.onStateChange({ data: 2 }) }
		seekTo(seconds) { this.time = seconds }
	},
}
window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady()
`

/** A stand-in for the Spotify iFrame API: replaces the element and plays on demand (`window.__spotify`). */
const spotifyStub = `
setTimeout(() => window.onSpotifyIframeApiReady({
	createController(element, options, ready) {
		const frame = document.createElement('iframe')
		frame.title = 'Spotify API player'
		frame.setAttribute('data-api-player', '')
		element.replaceWith(frame)
		const listeners = {}
		const controller = {
			position: 0,
			paused: true,
			seeks: [],
			addListener(name, listener) { listeners[name] = listener },
			emit() {
				listeners.playback_update?.({ data: {
					isPaused: this.paused, position: this.position * 1000, duration: 1000000,
				} })
			},
			togglePlay() { this.paused = !this.paused; this.emit() },
			seek(seconds) { this.seeks.push(seconds); this.position = seconds; this.emit() },
			destroy() { frame.remove() },
		}
		window.__spotify = controller
		ready(controller)
		setTimeout(() => listeners.ready?.({}))
	},
}))
`

/** Serves the player embeds and APIs locally: stubs, or blocked like a content blocker would. */
async function players(
	page: Page,
	apis: { youtube: 'stub' | 'blocked'; spotify?: 'stub' | 'blocked' },
) {
	await page.route('https://i.ytimg.com/**', (route) => route.abort())
	await page.route('https://www.youtube-nocookie.com/embed/**', (route) =>
		route.fulfill({
			contentType: 'text/html',
			body: '<!doctype html><title>Video</title>',
		}),
	)
	await page.route('https://open.spotify.com/embed/episode/**', (route) =>
		route.fulfill({
			contentType: 'text/html',
			body: '<!doctype html><title>Episode</title>',
		}),
	)
	await page.route('https://www.youtube.com/iframe_api', (route) =>
		apis.youtube === 'stub'
			? route.fulfill({ contentType: 'text/javascript', body: youtubeStub })
			: route.abort('blockedbyclient'),
	)
	await page.route('https://open.spotify.com/embed/iframe-api/v1', (route) =>
		apis.spotify === 'stub'
			? route.fulfill({ contentType: 'text/javascript', body: spotifyStub })
			: route.abort('blockedbyclient'),
	)
}

/** Waits for the stand-in YouTube player, then runs `change` on it in the page. */
async function onPlayer(page: Page, change: string) {
	await page.waitForFunction(() => '__player' in window)
	await page.evaluate(`(() => { const player = window.__player; ${change} })()`)
}

async function backToList(page: Page) {
	await page
		.locator('article')
		.getByRole('link', { name: m.backToPosts })
		.click()
	await expect(page.locator('article')).toHaveCount(0)
}

test('video and podcast rows show their progress below about 90%; articles never do', async ({
	page,
}) => {
	await players(page, { youtube: 'blocked' })
	await readerFixture(page, {
		media: {
			bridges: { position: 300, duration: 1000 },
			material: { position: 950, duration: 1000 },
			// Articles never have a position; a stray one still shows nothing.
			craft: { position: 100, duration: 1000 },
		},
	})
	await page.goto('/?source=later')
	const started = rowItem(page, video)
	await expect(started.locator('[data-playback-bar]')).toHaveCount(1)
	await expect(started.locator('[data-time-left]')).toHaveText(
		m.minutesLeft(12),
	)
	await expect(row(page, video)).toHaveAccessibleDescription(
		inOrder(m.minutesLeftDescription(12)),
	)
	// Past about 90%: finished, no bar.
	await expect(
		rowItem(page, podcast).locator('[data-playback-bar]'),
	).toHaveCount(0)
	await expect(
		rowItem(page, article).locator('[data-playback-bar]'),
	).toHaveCount(0)
})

test(
	'review the progress bar with and without artwork, and the player keys',
	{ tag: '@visual' },
	async ({ page }, info) => {
		await players(page, { youtube: 'stub' })
		await page.route('https://open.spotify.com/oembed**', (route) =>
			route.abort(),
		)
		await readerFixture(page, {
			media: {
				bridges: { position: 300, duration: 1000 },
				material: { position: 420, duration: 1800 },
			},
		})
		await page.goto('/?source=later')
		await expect(
			rowItem(page, video).locator('[data-playback-bar]'),
		).toBeVisible()
		await page.screenshot({ path: info.outputPath('progress-artwork.png') })
		await page.goto(
			`/?source=${encodeURIComponent('https://spotify.com/show/material')}`,
		)
		await expect(
			rowItem(page, podcast).locator('[data-playback-bar]'),
		).toBeVisible()
		await page.screenshot({ path: info.outputPath('progress-no-artwork.png') })
		await page.goto(videoUrl)
		await expect(page.locator('article iframe')).toBeVisible()
		if (!isMobile(page))
			await expect(page.locator('[data-player-keys]')).toBeVisible()
		await page.screenshot({ path: info.outputPath('player-keys.png') })
	},
)

test('a video continues from its saved position, saves on pause and on leave, and stays unread in New posts', async ({
	page,
}) => {
	await players(page, { youtube: 'stub' })
	const { playbackRequests } = await readerFixture(page, {
		media: { bridges: { position: 300, duration: 1000 } },
	})
	await page.goto(videoUrl)
	const player = page.locator('article iframe')
	await expect(player).toHaveAttribute('src', /[?&]start=300(&|$)/)
	await expect(player).toHaveAttribute('src', /[?&]enablejsapi=1/)

	await onPlayer(
		page,
		'player.playVideo(); player.time = 420; player.pauseVideo()',
	)
	await expect.poll(() => playbackRequests).toEqual(['bridges 420/1000'])

	await onPlayer(page, 'player.time = 450; player.playVideo()')
	await backToList(page)
	await expect.poll(() => playbackRequests.at(-1)).toBe('bridges 450/1000')
	// Unfinished: still unread, still in New posts, with its progress.
	await expect(row(page, video)).toBeVisible()
	await expect(rowItem(page, video).locator('[data-unread-dot]')).toHaveCount(1)
	await expect(rowItem(page, video).locator('[data-time-left]')).toHaveText(
		m.minutesLeft(10),
	)
})

test('a video played further on another device continues from there', async ({
	page,
}) => {
	await players(page, { youtube: 'stub' })
	const { playbackRequests } = await readerFixture(page, {
		media: { bridges: { position: 300, duration: 1000 } },
	})
	await page.goto(videoUrl)
	await onPlayer(
		page,
		'player.playVideo(); player.time = 420; player.pauseVideo()',
	)
	await expect.poll(() => playbackRequests).toEqual(['bridges 420/1000'])
	await backToList(page)
	// The phone saves: this page isn't told.
	await page.evaluate(async () => {
		const { id } = await (await fetch('/api/auth/me')).json()
		await fetch('/api/feed/items/playback', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				userId: id,
				postId: 'bridges',
				position: 700,
				duration: 1000,
			}),
		})
	})
	await expect.poll(() => playbackRequests.at(-1)).toBe('bridges 700/1000')
	await row(page, video).click()
	await expect(page.locator('article iframe')).toHaveAttribute(
		'src',
		/[?&]start=700(&|$)/,
	)
})

test('a video becomes read at about 90% and leaves New posts when the reader leaves it', async ({
	page,
}) => {
	await players(page, { youtube: 'stub' })
	const { playbackRequests } = await readerFixture(page, {
		media: { bridges: { position: 600, duration: 1000 } },
	})
	await page.goto(videoUrl)
	await onPlayer(
		page,
		'player.playVideo(); player.time = 905; player.pauseVideo()',
	)
	await expect.poll(() => playbackRequests).toEqual(['bridges 905/1000'])
	await backToList(page)
	await expect(row(page, video)).toHaveCount(0)
})

test('a video its last save on leaving finishes leaves New posts too', async ({
	page,
}) => {
	await players(page, { youtube: 'stub' })
	const { playbackRequests } = await readerFixture(page, {
		media: { bridges: { position: 850, duration: 1000 } },
	})
	await page.goto(videoUrl)
	// Past about 90% while playing, and gone before the next 10-second save.
	await onPlayer(page, 'player.time = 905; player.playVideo()')
	await backToList(page)
	await expect.poll(() => playbackRequests).toEqual(['bridges 905/1000'])
	await expect(row(page, video)).toHaveCount(0)
})

test('m changes the read state whatever the progress and keeps the position', async ({
	page,
}) => {
	await players(page, { youtube: 'blocked' })
	const { playbackRequests } = await readerFixture(page, {
		media: { bridges: { position: 300, duration: 1000 } },
	})
	await page.goto('/?source=later&post=bridges')
	await expect(page.locator('article')).toBeVisible()
	await page.keyboard.press('m')
	await backToList(page)
	await expect(rowItem(page, video).locator('[data-unread-dot]')).toHaveCount(0)
	// Read with `m` before the end: the position, and so the bar, stay.
	await expect(rowItem(page, video).locator('[data-time-left]')).toHaveText(
		m.minutesLeft(12),
	)
	expect(playbackRequests).toEqual([])
})

test('Space plays and pauses with the reader focused, and the arrows move 10 seconds', async ({
	page,
}) => {
	test.skip(isMobile(page), 'Player keys are for keyboards')
	await players(page, { youtube: 'stub' })
	await readerFixture(page, {
		media: { bridges: { position: 300, duration: 1000 } },
	})
	await page.goto(videoUrl)
	await expect(page.locator('[data-player-keys]')).toBeVisible()
	const state = () => page.evaluate('window.__player.state')
	const time = () => page.evaluate('window.__player.time')

	await page.locator('article h1').click()
	await page.keyboard.press('Space')
	await expect.poll(state).toBe(1)
	await page.keyboard.press('ArrowRight')
	await expect.poll(time).toBe(310)
	await page.keyboard.press('ArrowLeft')
	await page.keyboard.press('ArrowLeft')
	await expect.poll(time).toBe(290)
	await page.keyboard.press('Space')
	await expect.poll(state).toBe(2)

	// On a button, Space presses the button and leaves the player alone.
	// The fixture video is a Favorite: Space on its button removes it.
	await page
		.locator('article')
		.getByRole('button', { name: m.favorited, exact: true })
		.focus()
	await page.keyboard.press('Space')
	await expect(
		page
			.locator('article')
			.getByRole('button', { name: m.favorite, exact: true }),
	).toBeVisible()
	expect(await state()).toBe(2)
})

test('a podcast continues from its saved position through the Spotify API', async ({
	page,
}) => {
	await players(page, { youtube: 'blocked', spotify: 'stub' })
	const { playbackRequests } = await readerFixture(page, {
		media: { material: { position: 120, duration: 1000 } },
	})
	await page.goto('/?source=later&post=material')
	// The API's player takes over from the plain embed.
	await expect(page.locator('article iframe[data-api-player]')).toBeVisible()
	await expect(page.locator('article iframe')).toHaveCount(1)
	await page.evaluate('window.__spotify.togglePlay()')
	await expect
		.poll(() => page.evaluate('window.__spotify.seeks'))
		.toEqual([120])
	await page.evaluate(
		'(() => { const s = window.__spotify; s.position = 130; s.togglePlay() })()',
	)
	await expect.poll(() => playbackRequests).toEqual(['material 130/1000'])
})

test('blocked player scripts keep the plain embed, with no errors and no player keys', async ({
	page,
}) => {
	const errors: string[] = []
	page.on('pageerror', (error) => errors.push(error.message))
	await players(page, { youtube: 'blocked', spotify: 'blocked' })
	const { playbackRequests } = await readerFixture(page, {
		media: { bridges: { position: 300, duration: 1000 } },
	})
	await page.goto(videoUrl)
	const player = page.locator('article iframe')
	await expect(player).toBeVisible()
	await expect(player).toHaveAttribute('src', /[?&]start=300(&|$)/)
	await expect(page.locator('[data-player-keys]')).toHaveCount(0)

	await page.goto('/?source=later&post=material')
	await expect(
		page.locator('article iframe[src*="open.spotify.com/embed/episode/"]'),
	).toBeVisible()
	await expect(page.locator('[data-player-keys]')).toHaveCount(0)
	expect(errors).toEqual([])
	expect(playbackRequests).toEqual([])
})
