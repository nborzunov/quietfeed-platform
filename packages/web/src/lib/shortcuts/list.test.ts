import assert from 'node:assert/strict'
import { test } from 'node:test'
import { effectiveBindings } from '../../../../api/src/domain/shortcuts/shortcutCatalog.ts'
import { messages as m } from '../i18n/en.ts'
import { deviceBindings } from './device.ts'
import {
	hiddenActions,
	sequenceHintRows,
	shortcutListGroups,
	shortcutSettingsGroups,
} from './list.ts'

test('the list groups actions in the design order and drops actions and groups without a key', () => {
	const groups = shortcutListGroups(effectiveBindings({}))
	assert.deepEqual(
		groups.map((group) => group.group),
		['move', 'posts', 'playback', 'help'],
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
		effectiveBindings({ 'kind.video': 'y' }),
	)[0].rows
	assert.equal(
		changed.some((row) => row.id === 'kind'),
		false,
	)
	assert.deepEqual(changed.find((row) => row.id === 'kind.video')?.keys, {
		binding: 'y',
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

test('the "Go to" hint lists the second key of every sequence that starts with the key', () => {
	assert.deepEqual(
		sequenceHintRows(effectiveBindings({}), 'g').map((row) => row.key),
		['n', 'f', 'l', 's'],
	)
	assert.deepEqual(
		sequenceHintRows(effectiveBindings({ 'go.digests': 'g d' }), 'g').map(
			(row) => [row.id, row.key],
		)[3],
		['go.digests', 'd'],
	)
	assert.deepEqual(sequenceHintRows(effectiveBindings({}), 'j'), [])
})

test('without global search no list names its shortcut', () => {
	const bindings = deviceBindings({})
	const ids = (account: { searchEnabled: boolean } | null) => {
		const hidden = hiddenActions(account)
		return [
			...shortcutListGroups(bindings, hidden).flatMap((group) =>
				group.rows.map((row) => row.id),
			),
			...shortcutSettingsGroups(bindings, {}, hidden).flatMap((group) =>
				group.actions.map((action) => action.id),
			),
		].filter((id) => id === 'search.open')
	}
	assert.equal(ids({ searchEnabled: true }).length, 2)
	assert.equal(ids({ searchEnabled: false }).length, 0)
	assert.equal(ids(null).length, 0)
})
