import assert from 'node:assert/strict'
import { test } from 'node:test'
import { topicShortcuts, type TopicShortcutView } from './shortcuts.ts'

function harness(view: Partial<TopicShortcutView>) {
	const calls: string[] = []
	const handlers = topicShortcuts(
		() => ({
			focusedTopicId: null,
			openTopicId: null,
			openFeedTopicId: null,
			showTopics: true,
			...view,
		}),
		{
			toggle: (id) => calls.push(`toggle ${id}`),
			setShowTopics: (on) => calls.push(`show ${on}`),
			openStructure: (id) => calls.push(`organize ${id}`),
		},
	)
	return { handlers, calls }
}

test('x toggles the focused Topic, else the open Topic, else the open Subscription’s Topic', () => {
	for (const [view, expected] of [
		[
			{ focusedTopicId: 'a', openTopicId: 'b', openFeedTopicId: 'c' },
			['toggle a'],
		],
		[{ openTopicId: 'b', openFeedTopicId: 'c' }, ['toggle b']],
		[{ openFeedTopicId: 'c' }, ['toggle c']],
		[{}, []],
		[{ openTopicId: 'b', showTopics: false }, []],
	] as const) {
		const { handlers, calls } = harness(view)
		handlers['topics.toggle']?.()
		assert.deepEqual(calls, expected)
	}
})

test('t flips Show Topics and e opens the structure dialog on the open Topic', () => {
	const { handlers, calls } = harness({ openTopicId: 'b', showTopics: false })
	handlers['topics.show']?.()
	handlers['topics.organize']?.()
	assert.deepEqual(calls, ['show true', 'organize b'])
})
