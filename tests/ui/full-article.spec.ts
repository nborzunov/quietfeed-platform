import { test, expect } from './test'
import { readerFixture } from './fixtures'
import { m } from '../copy'

/** A summary-only Source's Post: the summary at once, then the whole article. */

const whole = `<p>The whole article begins.</p>
	<img src="https://images.example/bridge.png" alt="A bridge" onerror="document.title = 'ran'">
	<script>document.title = 'ran'</script>
	<h2>A second part</h2><p>${'It goes on at length. '.repeat(60)}</p>`

test(
	'the summary shows at once and the article takes its place, without its scripts',
	{ tag: '@visual' },
	async ({ page }, info) => {
		const { server } = await readerFixture(page)
		const post = server.posts.find(({ postId }) => postId === 'tools')!
		post.content = '<p>Summed up here.</p>'
		post.article = whole
		// The answer waits until the summary was seen.
		let answer = () => {}
		const seen = new Promise<void>((resolve) => (answer = resolve))
		await page.route('**/feed/post/article', async (route) => {
			await seen
			await route.fallback()
		})
		await page.goto('/?source=later&post=tools')
		const reader = page.locator('[data-reader]')
		await expect(reader.getByText('Summed up here.')).toBeVisible()
		answer()
		await expect(reader.getByText('The whole article begins.')).toBeVisible()
		await expect(reader.getByText('Summed up here.')).toHaveCount(0)
		await expect(
			reader.getByRole('heading', { name: 'A second part' }),
		).toBeVisible()
		await expect(page).not.toHaveTitle('ran')
		await page.screenshot({ path: info.outputPath('full-article.png') })
	},
)

test('pointing at a row does not load its article', async ({ page }, info) => {
	test.skip(info.project.name.startsWith('mobile'), 'No pointer hovers there')
	const { server } = await readerFixture(page)
	const post = server.posts.find(({ laterAt }) => laterAt)!
	const asked: string[] = []
	page.on('request', (request) => asked.push(new URL(request.url()).pathname))
	await page.goto('/?source=later')
	const row = page.getByRole('link', {
		name: m.openPost(post.title),
		exact: true,
	})
	// Until the page listens to the pointer, hovering does nothing.
	await expect(async () => {
		await page.mouse.move(0, 0)
		await row.hover()
		await expect
			.poll(() => asked.some((path) => path.endsWith('/feed/post')), {
				timeout: 1000,
			})
			.toBe(true)
	}).toPass()
	expect(asked.filter((path) => path.endsWith('/article'))).toEqual([])
	await row.click()
	await expect
		.poll(() => asked.filter((path) => path.endsWith('/article')).length)
		.toBeGreaterThan(0)
})
