import assert from 'node:assert/strict'
import { test } from 'node:test'
import { effectiveBindings } from '../../../../api/src/domain/shortcuts/shortcutCatalog.ts'
import { messages as m } from '../i18n/en.ts'
import { shortcutListGroups, shortcutSettingsGroups } from './list.ts'

test('the list groups actions in the design order and drops empty groups', () => {
	const groups = shortcutListGroups(effectiveBindings({}))
	assert.deepEqual(
		groups.map((group) => group.group),
		['move', 'posts', 'help'],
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

test('Settings lists every action with its default', () => {
	const groups = shortcutSettingsGroups()
	const all = groups.flatMap((group) => group.actions)
	assert.equal(
		all.find((action) => action.id === 'kind.video')?.defaultBinding,
		'3',
	)
})
