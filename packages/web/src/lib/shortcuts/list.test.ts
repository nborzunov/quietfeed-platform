import assert from 'node:assert/strict'
import { test } from 'node:test'
import { effectiveBindings } from '../../../../api/src/domain/shortcuts/shortcutCatalog.ts'
import { messages as m } from '../i18n/en.ts'
import { shortcutListGroups, shortcutSettingsGroups } from './list.ts'

test('the list groups actions in the design order and drops empty groups', () => {
	const groups = shortcutListGroups(effectiveBindings({}))
	assert.deepEqual(
		groups.map((group) => group.group),
		['move', 'topics', 'posts', 'playback', 'help'],
	)
	const help = groups.at(-1)!
	assert.deepEqual(help.rows, [
		{
			id: 'help.shortcuts',
			label: m.shortcuts.actions['help.shortcuts'],
			keys: { binding: '?' },
		},
	])
})

test('the Kind tabs read as one "1 to 4" row while their keys stay consecutive', () => {
	const rows = shortcutListGroups(effectiveBindings({}))[0].rows
	assert.deepEqual(
		rows.find((row) => row.id === 'kind'),
		{ id: 'kind', label: m.shortcuts.kindTabs, keys: { range: ['1', '4'] } },
	)
	const changed = shortcutListGroups(
		effectiveBindings({ 'kind.video': 'v' }),
	)[0].rows
	assert.equal(
		changed.some((row) => row.id === 'kind'),
		false,
	)
	assert.deepEqual(changed.find((row) => row.id === 'kind.video')?.keys, {
		binding: 'v',
	})
})

test('Settings rows carry the key, the default and whether the reader changed it', () => {
	const custom = { 'subscription.refresh': 'j' }
	const all = shortcutSettingsGroups(effectiveBindings(custom), custom).flatMap(
		(group) => group.actions,
	)
	const refresh = all.find((action) => action.id === 'subscription.refresh')
	assert.deepEqual(
		[refresh?.binding, refresh?.defaultBinding, refresh?.changed],
		['j', 'r', true],
	)
	// Its default taken by another action's key: no key, nothing to reset.
	const next = all.find((action) => action.id === 'post.next')
	assert.deepEqual([next?.binding, next?.changed], [null, false])
})
