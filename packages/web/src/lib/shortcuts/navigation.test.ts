import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appShortcuts } from './navigation.ts'

test('area shortcuts go to their pages; New posts keeps the Kind tab', () => {
	const calls: string[] = []
	const handlers = appShortcuts({
		navigate: (href) => calls.push(href),
		kind: () => 'video',
		openList: () => calls.push('list'),
	})
	for (const id of [
		'go.newPosts',
		'go.favorites',
		'go.later',
		'go.digests',
		'go.notifications',
		'go.settings',
		'help.shortcuts',
	] as const)
		handlers[id]?.()
	assert.deepEqual(calls, [
		'/?kind=video',
		'/?source=favorite',
		'/?source=later',
		'/digests',
		'/notifications',
		'/settings',
		'list',
	])
})
