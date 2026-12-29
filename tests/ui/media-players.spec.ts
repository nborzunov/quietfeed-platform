import { m } from '../copy.ts'
import { test, expect, type Page } from './test.ts'
import { readerFixture } from './fixtures'

const videoPost = '/?source=later&post=bridges'
const twitchLink = 'https://www.twitch.tv/videos/2960555530'
const soundcloudPost = '/?source=later&post=material'

/** A stand-in for the Vimeo Player API; it names its old place once while it seeks. */
const vimeoStub = `
window.Vimeo = { Player: class {
	constructor() {
		this.time = 300; this.playing = false; this.listeners = {}
		window.__player = this
	}
	on(event, listener) { this.listeners[event] = listener }
	emit(event) { this.listeners[event]?.({ seconds: this.time, duration: 1000 }) }
	ready() { return Promise.resolve() }
	getDuration() { return Promise.resolve(1000) }
	play() { this.playing = true; this.emit('play'); return Promise.resolve() }
	pause() { this.playing = false; this.emit('pause'); return Promise.resolve() }
	setCurrentTime(seconds) { this.emit('timeupdate'); this.time = seconds; this.emit('seeked'); return Promise.resolve(seconds) }
} }
`

/**
 * A stand-in for the SoundCloud Widget API: it ignores a seek before it first
 * plays, and names its old place once after one.
 */
const soundcloudStub = `
window.SC = { Widget: () => {
	const widget = window.__player = {
		time: 0, playing: false, seeks: [], listeners: {},
		bind(event, listener) {
			this.listeners[event] = listener
			if (event === 'ready') setTimeout(() => listener())
		},
		unbind(event) { delete this.listeners[event] },
		getDuration(give) { give(1000000) },
		progress() { this.listeners.playProgress?.({ currentPosition: this.time * 1000 }) },
		seekTo(position) { if (!this.started) return; this.seeks.push(position / 1000); this.progress(); this.time = position / 1000 },
		toggle() {
			this.playing = !this.playing; this.started = true
			this.listeners[this.playing ? 'play' : 'pause']?.()
		},
	}
	return widget
} }
`

/**
 * A stand-in for Twitch's player, which makes its own frame. As the real one,
 * it pauses, naming its old place, before each move while it plays, and when
 * paused it tells a new place only with the event. The frame's address names
 * the open page, whatever the options say.
 */
const twitchStub = `
window.Twitch = { Player: class {
	constructor(host, options) {
		this.options = options; this.time = 0; this.playing = false; this.listeners = {}
		const frame = document.createElement('iframe')
		frame.src = 'https://player.twitch.tv/?' + new URLSearchParams({ ...options, referrer: document.location.href })
		host.appendChild(frame)
		window.__player = this
		const start = Number(options.time.slice(0, -1))
		setTimeout(() => {
			this.emit('ready', {})
			this.next = start
			this.emit('seek', { position: start })
		})
	}
	addEventListener(event, listener) { this.listeners[event] = listener }
	emit(event, data) { this.listeners[event]?.(data) }
	getCurrentTime() { return this.time }
	getDuration() { return 1000 }
	play() { this.time = this.next; this.playing = true; this.emit('play', {}); this.emit('playing', {}) }
	pause() { this.playing = false; this.emit('pause', {}) }
	seek(position) {
		const playing = this.playing
		if (playing) this.pause()
		this.next = position
		this.emit('seek', { position })
		if (playing) this.play()
	}
	destroy() { this.destroyed = true }
} }
`

async function players(
	page: Page,
	script: 'stub' | 'blocked',
	video = 'https://vimeo.com/76979871',
) {
	for (const [host, stub] of [
		['https://player.vimeo.com/', vimeoStub],
		['https://w.soundcloud.com/', soundcloudStub],
		['https://player.twitch.tv/', twitchStub],
	] as const)
		await page.route(`${host}**`, (route) => {
			if (route.request().resourceType() !== 'script')
				return route.fulfill({
					contentType: 'text/html',
					body: '<!doctype html><title>Player</title>',
				})
			return script === 'stub'
				? route.fulfill({ contentType: 'text/javascript', body: stub })
				: route.abort('blockedbyclient')
		})
	return readerFixture(page, {
		media: {
			bridges: { position: 300, duration: 1000 },
			material: { position: 120, duration: 1000 },
		},
		mediaLinks: {
			bridges: video,
			material: 'https://soundcloud.com/flume/all-of-the-worlds',
		},
	})
}

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 0) < 768
const inPlayer = (page: Page, code: string) =>
	page.evaluate(`(() => { const player = window.__player; ${code} })()`)
const played = (page: Page, value: string) =>
	expect.poll(() => page.evaluate(`window.__player?.${value}`))

test('a Vimeo video continues from its saved position and saves on pause', async ({
	page,
}) => {
	const { playbackRequests } = await players(page, 'stub')
	await page.goto(videoPost)
	await expect(page.locator('article iframe')).toHaveAttribute(
		'src',
		/^https:\/\/player\.vimeo\.com\/video\/76979871\?dnt=1#t=300s$/,
	)
	await page.waitForFunction('window.__player?.listeners.seeked')
	await inPlayer(page, 'player.play(); player.time = 420; player.pause()')
	await expect.poll(() => playbackRequests).toEqual(['bridges 420/1000'])
})

test('a SoundCloud track continues from its saved position and saves on pause', async ({
	page,
}) => {
	const { playbackRequests } = await players(page, 'stub')
	await page.goto(soundcloudPost)
	await expect(page.locator('article iframe')).toHaveAttribute(
		'src',
		/^https:\/\/w\.soundcloud\.com\/player\/\?url=https%3A%2F%2Fsoundcloud\.com%2Fflume%2Fall-of-the-worlds$/,
	)
	await page.waitForFunction('window.__player?.listeners.playProgress')
	await inPlayer(page, 'player.toggle()')
	await played(page, 'seeks').toEqual([120])
	// The old place it named while seeking is not saved.
	await inPlayer(page, 'player.time = 130; player.progress(); player.toggle()')
	await expect.poll(() => playbackRequests).toEqual(['material 130/1000'])
})

for (const [name, url, start, video] of [
	[m.help.integrations.pages.vimeo.title, videoPost, 300, undefined],
	[m.help.integrations.pages.soundcloud.title, soundcloudPost, 120, undefined],
	[m.help.integrations.pages.twitch.title, videoPost, 300, twitchLink],
] as const)
	test(`the player keys play, pause and move a ${name} Post`, async ({
		page,
	}) => {
		test.skip(isMobile(page), 'Player keys are for keyboards')
		await players(page, 'stub', video)
		await page.goto(url)
		await expect(page.locator('[data-player-keys]')).toBeVisible()
		await page.locator('article h1').click()
		await page.keyboard.press('Space')
		await played(page, 'playing').toBe(true)
		await page.keyboard.press('ArrowRight')
		await page.keyboard.press('ArrowRight')
		await played(page, 'time').toBe(start + 20)
		await page.keyboard.press('Space')
		await played(page, 'playing').toBe(false)
	})

test('blocked Vimeo and SoundCloud scripts keep the plain embed', async ({
	page,
}) => {
	const errors: string[] = []
	page.on('pageerror', (error) => errors.push(error.message))
	const { playbackRequests } = await players(page, 'blocked')
	for (const url of [videoPost, soundcloudPost]) {
		await page.goto(url)
		await expect(page.locator('article iframe')).toBeVisible()
		await expect(page.locator('[data-player-keys]')).toHaveCount(0)
	}
	expect(errors).toEqual([])
	expect(playbackRequests).toEqual([])
})

test('a SoundCloud track moved before it first plays keeps its place', async ({
	page,
}) => {
	test.skip(isMobile(page), 'Player keys are for keyboards')
	await players(page, 'stub')
	await page.goto(soundcloudPost)
	await expect(page.locator('[data-player-keys]')).toBeVisible()
	await page.locator('article h1').click()
	await page.keyboard.press('ArrowRight')
	await page.keyboard.press('Space')
	await played(page, 'time').toBe(130)
})

test('Bandcamp keeps playing when the theme changes', async ({ page }) => {
	const loads: string[] = []
	await page.route('https://bandcamp.com/EmbeddedPlayer/**', (route) => {
		loads.push(route.request().url())
		return route.fulfill({ contentType: 'text/html', body: '<p>Player</p>' })
	})
	const id = 'bandcamp:c418/album/942290297'
	await readerFixture(page, { postIds: { material: id } })
	await page.emulateMedia({ colorScheme: 'light' })
	await page.goto(`/?source=later&post=${encodeURIComponent(id)}`)
	const player = page.locator('article iframe')
	await expect(player).toHaveAttribute('src', /\/album=942290297\//)
	await expect(player.contentFrame().getByText('Player')).toBeVisible()
	await page.emulateMedia({ colorScheme: 'dark' })
	await expect(page.locator('html')).toHaveClass(/\bdark\b/)
	await page.waitForTimeout(300)
	expect(loads).toHaveLength(1)
})

test('a Twitch broadcast continues from its saved position and saves on pause', async ({
	page,
}) => {
	const { playbackRequests } = await players(page, 'stub', twitchLink)
	await page.emulateMedia({ colorScheme: 'light' })
	await page.goto(videoPost)
	const player = page.locator('article iframe')
	await expect(player).toHaveCount(1)
	await expect(player).toHaveAttribute('title', /\S/)
	await expect(player).toHaveAttribute('src', /video=2960555530&parent=/)
	await played(page, 'next').toBe(300)
	expect(await page.evaluate('window.__player.options.time')).toBe('300s')
	await inPlayer(page, 'player.first = true; player.play()')
	// A theme change leaves the same player playing.
	await page.emulateMedia({ colorScheme: 'dark' })
	await expect(page.locator('html')).toHaveClass(/\bdark\b/)
	expect(await page.evaluate('window.__player.first')).toBe(true)
	await inPlayer(page, 'player.time = 420; player.pause()')
	await expect.poll(() => playbackRequests).toEqual(['bridges 420/1000'])
})

/** Every request to Twitch: its address and the page it says it comes from. */
function twitchRequests(page: Page) {
	const requests: { url: string; referer: string | undefined }[] = []
	page.on('request', (request) => {
		if (new URL(request.url()).hostname.endsWith('twitch.tv'))
			requests.push({
				url: request.url(),
				referer: request.headers().referer,
			})
	})
	return requests
}

test('Twitch learns the broadcast and the app, not the open page', async ({
	page,
}) => {
	const requests = twitchRequests(page)
	await players(page, 'stub', twitchLink)
	await page.goto(videoPost)
	await played(page, 'next').toBe(300)
	await expect.poll(() => requests.length).toBe(2)
	const { origin, hostname } = new URL(page.url())
	expect(requests.map(({ url }) => url)).toEqual([
		'https://player.twitch.tv/js/embed/v1.js',
		`https://player.twitch.tv/?video=2960555530&parent=${hostname}&time=300s&autoplay=false`,
	])
	for (const { referer } of requests)
		expect([undefined, `${origin}/`]).toContain(referer)
	expect(
		await page
			.locator('article iframe')
			.contentFrame()
			.locator('html')
			.evaluate(() => document.referrer),
	).toBe(`${origin}/`)
})

test('a Twitch script that places its frame another way leaves the plain player', async ({
	page,
}) => {
	const requests = twitchRequests(page)
	await players(page, 'stub', twitchLink)
	await page.route('https://player.twitch.tv/js/**', (route) =>
		route.fulfill({
			contentType: 'text/javascript',
			body: twitchStub.replace('host.appendChild(', 'host.prepend('),
		}),
	)
	await page.goto(videoPost)
	await expect(page.locator('article iframe')).toHaveAttribute(
		'src',
		/^https:\/\/player\.twitch\.tv\/\?video=2960555530&parent=[^&]+&time=300s&autoplay=false$/,
	)
	await played(page, 'destroyed').toBe(true)
	await expect(page.locator('[data-player-keys]')).toHaveCount(0)
	expect(requests.filter(({ url }) => url.includes('referrer'))).toEqual([])
})

test('the player keys move a paused Twitch broadcast from its new place', async ({
	page,
}) => {
	test.skip(isMobile(page), 'Player keys are for keyboards')
	await players(page, 'stub', twitchLink)
	await page.goto(videoPost)
	await expect(page.locator('[data-player-keys]')).toBeVisible()
	await inPlayer(page, 'player.play(); player.pause(); player.seek(600)')
	await page.locator('article h1').click()
	await page.keyboard.press('ArrowRight')
	await played(page, 'next').toBe(610)
	await page.keyboard.press('Space')
	await played(page, 'time').toBe(610)
})

test('a blocked Twitch script leaves its plain player', async ({ page }) => {
	const errors: string[] = []
	page.on('pageerror', (error) => errors.push(error.message))
	const { playbackRequests } = await players(page, 'blocked', twitchLink)
	await page.goto(videoPost)
	await expect(page.locator('article iframe')).toHaveAttribute(
		'src',
		/^https:\/\/player\.twitch\.tv\/\?video=2960555530&parent=[^&]+&time=300s&autoplay=false$/,
	)
	await expect(page.locator('[data-player-keys]')).toHaveCount(0)
	expect(errors).toEqual([])
	expect(playbackRequests).toEqual([])
})

test('a broadcast Twitch deleted leaves the Post open with its link', async ({
	page,
}) => {
	const { playbackRequests } = await players(page, 'stub', twitchLink)
	// Its player stays empty and never says it is ready.
	await page.route('https://player.twitch.tv/js/**', (route) =>
		route.fulfill({
			contentType: 'text/javascript',
			body: twitchStub.replace('setTimeout(', '(() => {})('),
		}),
	)
	await page.goto(videoPost)
	await expect(page.locator('article iframe')).toBeVisible()
	await expect(page.locator('article h1')).toBeVisible()
	// On a phone the link is in the More menu.
	if (!isMobile(page))
		await expect(
			page.locator(`article a[href="${twitchLink}"]`).first(),
		).toBeVisible()
	await expect(page.locator('[data-player-keys]')).toHaveCount(0)
	expect(playbackRequests).toEqual([])
})

test('a Twitch broadcast that ended is saved as finished', async ({ page }) => {
	const { playbackRequests } = await players(page, 'stub', twitchLink)
	await page.goto(videoPost)
	await played(page, 'next').toBe(300)
	await inPlayer(
		page,
		"player.play(); player.time = 850; player.playing = false; player.emit('ended', {})",
	)
	await expect.poll(() => playbackRequests).toEqual(['bridges 1000/1000'])
})

test('a Twitch broadcast dragged to its end while paused is saved as finished', async ({
	page,
}) => {
	const { playbackRequests } = await players(page, 'stub', twitchLink)
	await page.goto(videoPost)
	await played(page, 'next').toBe(300)
	await inPlayer(
		page,
		"player.play(); player.time = 420; player.pause(); player.emit('ended', {})",
	)
	await expect
		.poll(() => playbackRequests)
		.toEqual(['bridges 420/1000', 'bridges 1000/1000'])
})

test('a Twitch broadcast that ends before it answers a key is saved as finished', async ({
	page,
}) => {
	test.skip(isMobile(page), 'Player keys are for keyboards')
	const { playbackRequests } = await players(page, 'stub', twitchLink)
	await page.goto(videoPost)
	await expect(page.locator('[data-player-keys]')).toBeVisible()
	await inPlayer(page, 'player.play(); player.seek = () => {}')
	await page.locator('article h1').click()
	await page.keyboard.press('ArrowLeft')
	await inPlayer(
		page,
		// Then whatever a player may still say after its end.
		"player.emit('ended', {}); player.emit('ended', {}); player.emit('pause', {})",
	)
	await expect.poll(() => playbackRequests).toEqual(['bridges 1000/1000'])
})

test('a Twitch broadcast that ended on a key follows the reader back', async ({
	page,
}) => {
	test.skip(isMobile(page), 'Player keys are for keyboards')
	await players(page, 'stub', twitchLink)
	await page.goto(videoPost)
	await expect(page.locator('[data-player-keys]')).toBeVisible()
	await inPlayer(
		page,
		'player.play(); player.time = 995; player.pause(); player.seek = (to) => { player.next = to }',
	)
	await page.locator('article h1').click()
	await page.keyboard.press('ArrowRight')
	await played(page, 'next').toBe(1000)
	// It ends before it answers the key; then the reader drags it back.
	await inPlayer(
		page,
		"player.emit('ended', {}); player.emit('seek', { position: 300 })",
	)
	await page.keyboard.press('ArrowRight')
	await played(page, 'next').toBe(310)
})
