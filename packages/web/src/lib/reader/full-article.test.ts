import assert from 'node:assert/strict'
import { afterEach, beforeEach, mock, test } from 'node:test'
import { get } from 'svelte/store'
import type { ArticleAnswer, OpenedPost } from '../api.ts'
import { createFullArticle, withFullArticle } from './full-article.ts'

const post = (patch: Partial<OpenedPost> = {}): OpenedPost => ({
	postId: 'a',
	rssLink: 'https://news.example/feed',
	link: 'https://news.example/a',
	pubDate: '',
	contentSnippet: '',
	content: 'Summary',
	read: false,
	canSubscribe: true,
	subscribed: true,
	kind: 'posts',
	...patch,
})

/** The API's answers, one per question; the last one repeats. */
function world(...answers: (ArticleAnswer | Error)[]) {
	const asked: string[] = []
	const article = createFullArticle({
		askForArticle: async (_userId, postId) => {
			asked.push(postId)
			const answer = answers.length > 1 ? answers.shift()! : answers[0]!
			if (answer instanceof Error) throw answer
			return answer
		},
		getPost: async (_userId, postId) =>
			post({ postId, content: 'Whole', lengthSeconds: 300 }),
	})
	return { asked, article }
}

const settle = async () => {
	for (let turn = 0; turn < 10; turn++) await Promise.resolve()
}
const pass = async (ms: number) => {
	mock.timers.tick(ms)
	await settle()
}

beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }))
afterEach(() => mock.timers.reset())

test('the summary is replaced once the article is ready', async () => {
	const { article, asked } = world('loading', 'loading', 'ready')
	article.open(post(), 'u')
	await settle()
	assert.equal(withFullArticle(post(), get(article))?.content, 'Summary')
	await pass(1_000)
	await pass(1_000)
	assert.equal(withFullArticle(post(), get(article))?.content, 'Whole')
	// Another Post never shows it.
	const other = post({ postId: 'b' })
	assert.equal(withFullArticle(other, get(article)), other)
	await pass(60_000)
	assert.equal(asked.length, 3)
})

test('no article, trouble, or one that never comes: the summary stays and asking ends', async () => {
	for (const [answer, times] of [
		['none', 1],
		[new Error('offline'), 1],
		['loading', 9],
	] as const) {
		const { article, asked } = world(answer)
		article.open(post(), 'u')
		await settle()
		for (let second = 0; second < 90; second++) await pass(1_000)
		assert.equal(get(article), null)
		assert.equal(asked.length, times, String(answer))
	}
})

test('leaving the Post ends the asking', async () => {
	const { article, asked } = world('loading', 'ready')
	article.open(post(), 'u')
	await settle()
	article.leave()
	await pass(60_000)
	assert.deepEqual([asked, get(article)], [['a'], null])
})

test('videos, podcasts, social Posts and whole articles are not asked about', async () => {
	const { article, asked } = world('ready')
	for (const patch of [
		{ kind: 'video' },
		{ kind: 'podcast' },
		{ short: true },
		{ fullArticle: true },
	] as const)
		article.open(post(patch), 'u')
	await settle()
	assert.deepEqual(asked, [])
})

test('the open Post also gets the length of its full article', async () => {
	const { article } = world('ready')
	article.open(post(), 'reader')
	await settle()
	assert.equal(withFullArticle(post(), get(article))?.lengthSeconds, 300)
})
