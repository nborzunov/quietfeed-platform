import { test, expect, type Page } from './test'
import { readerFixture } from './fixtures'
import { serveAudio } from './audio'
import { m } from '../copy'

/** The app's own player for an RSS podcast's episode. */

const audioUrl = 'https://audio.example/episode.wav'
const url = '/?source=later&post=material'
const title = 'A conversation about making'

async function openEpisode(page: Page) {
	const fixture = await readerFixture(page)
	const post = fixture.server.posts.find(({ postId }) => postId === 'material')!
	post.audioUrl = audioUrl
	const player = page.getByRole('group', { name: m.audio.player(title) })
	return {
		post,
		player,
		position: player.getByRole('slider', { name: m.audio.position }),
		play: player.getByRole('button', { name: m.audio.play, exact: true }),
		pause: player.getByRole('button', { name: m.audio.pause, exact: true }),
		audio: <T>(read: (audio: HTMLAudioElement) => T) =>
			player.locator('audio').evaluate(read as (node: Element) => T),
	}
}

test(
	'an episode plays, seeks, skips, keeps its speed, and continues after a reload',
	{ tag: '@visual' },
	async ({ page }, info) => {
		const { post, player, position, play, pause, audio } =
			await openEpisode(page)
		post.playback = { position: 20, duration: 200 }
		const requests = await serveAudio(page, audioUrl, 200)
		await page.goto(url)
		await expect(position).toHaveValue('20')
		await page.screenshot({ path: info.outputPath('episode.png') })
		expect(requests).toEqual([])

		await play.click()
		await expect(pause).toBeVisible()
		await expect
			.poll(() => audio(({ currentTime }) => currentTime))
			.toBeGreaterThan(20)
		await player.getByRole('button', { name: m.audio.ahead(30) }).click()
		await expect
			.poll(() => audio(({ currentTime }) => currentTime))
			.toBeGreaterThan(50)
		await player.getByRole('button', { name: m.audio.back(15) }).click()
		await expect
			.poll(() => audio(({ currentTime }) => currentTime))
			.toBeLessThan(45)

		await player.getByRole('button', { name: m.audio.speed }).click()
		await page.screenshot({ path: info.outputPath('episode-speed.png') })
		await page.getByRole('menuitemradio', { name: m.audio.times(1.5) }).click()
		expect(await audio(({ playbackRate }) => playbackRate)).toBe(1.5)

		await position.fill('100')
		await expect
			.poll(() => audio(({ currentTime }) => currentTime))
			.toBeGreaterThanOrEqual(100)
		await pause.click()
		await expect.poll(() => post.playback?.position).toBeGreaterThanOrEqual(100)

		await page.reload()
		await expect
			.poll(async () => Number(await position.inputValue()))
			.toBeGreaterThanOrEqual(100)
		await expect(
			player.getByRole('button', { name: m.audio.speed }),
		).toHaveText(m.audio.times(1.5))
		await play.click()
		await expect(pause).toBeVisible()
		expect(await audio(({ playbackRate }) => playbackRate)).toBe(1.5)
	},
)

test('the player keys work, and the episode is read near its end', async ({
	page,
}) => {
	const { post, position, play, pause, audio } = await openEpisode(page)
	post.read = false
	await serveAudio(page, audioUrl, 100)
	await page.goto(url)
	if ((page.viewportSize()?.width ?? 0) < 768) await play.click()
	else {
		// The keys are for keyboards.
		await expect(page.locator('[data-player-keys]')).toBeVisible()
		await page.locator('article h1').click()
		await page.keyboard.press('Space')
		await expect(pause).toBeVisible()
		await page.keyboard.press('ArrowRight')
		await expect
			.poll(() => audio(({ currentTime }) => currentTime))
			.toBeGreaterThan(9)
	}
	expect(post.read).toBe(false)
	await position.fill('92')
	await pause.click()
	await expect.poll(() => post.read).toBe(true)
})

test(
	'an episode whose file can’t be reached says so and offers the original',
	{ tag: '@visual' },
	async ({ page }, info) => {
		const { player, play } = await openEpisode(page)
		await page.route(audioUrl, (route) => route.abort())
		await page.goto(url)
		await play.click()
		await expect(player.getByRole('status')).toContainText(m.audio.failed)
		await expect(
			player.getByRole('link', { name: m.openOriginal }),
		).toBeVisible()
		await page.screenshot({ path: info.outputPath('episode-failed.png') })
		await page.unroute(audioUrl)
		await serveAudio(page, audioUrl, 60)
		await player.getByRole('button', { name: m.audio.retry }).click()
		await expect(
			player.getByRole('button', { name: m.audio.pause, exact: true }),
		).toBeVisible()
		await expect(player.getByRole('status')).toHaveCount(0)
	},
)
