import { m } from '../copy.ts'
import { test, expect, type Page } from '@playwright/test'
import { readerFixture } from './fixtures'

const vimeoPost = '/?source=later&post=bridges'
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

async function players(page: Page, script: 'stub' | 'blocked') {
	for (const [host, stub] of [
		['https://player.vimeo.com/', vimeoStub],
		['https://w.soundcloud.com/', soundcloudStub],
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
			bridges: 'https://vimeo.com/76979871',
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
	await page.goto(vimeoPost)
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

for (const [name, url, start] of [
	[m.help.integrations.pages.vimeo.title, vimeoPost, 300],
	[m.help.integrations.pages.soundcloud.title, soundcloudPost, 120],
] as const)
	test(`the player keys play, pause and move a ${name} Post`, async ({
		page,
	}) => {
		test.skip(isMobile(page), 'Player keys are for keyboards')
		await players(page, 'stub')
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
	for (const url of [vimeoPost, soundcloudPost]) {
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
