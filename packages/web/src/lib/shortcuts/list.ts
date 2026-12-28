import { messages as m } from '../i18n/en.ts'
// The one runtime import from the API, allowed because the file imports nothing
// (enforced by `notifications/rules.shared.test.ts`).
import {
	bindingOnDevice,
	SHORTCUT_ACTIONS,
	SHORTCUT_GROUPS,
	type CustomShortcuts,
	type ShortcutActionId,
	type ShortcutBindings,
	type ShortcutGroup,
} from '../../../../api/src/domain/shortcuts/shortcutCatalog.ts'
import { primaryModifier } from './device.ts'

export type ShortcutKeys =
	{ binding: string | null } | { range: readonly [string, string] }

export type ShortcutListRow = { id: string; label: string; keys: ShortcutKeys }

export type ShortcutListGroup = {
	group: ShortcutGroup
	label: string
	rows: ShortcutListRow[]
}

const KIND_ACTIONS: readonly ShortcutActionId[] = [
	'kind.all',
	'kind.posts',
	'kind.video',
	'kind.podcast',
]

/** The Kind tabs read as one "1 to 4" row while they keep consecutive digits. */
function kindRange(
	bindings: ShortcutBindings,
): readonly [string, string] | null {
	const keys = KIND_ACTIONS.map((id) => bindings[id])
	const first = Number(keys[0])
	const consecutive = keys.every(
		(key, index) =>
			key !== null && /^\d$/.test(key) && Number(key) === first + index,
	)
	if (!consecutive) return null
	return [keys[0]!, keys[keys.length - 1]!]
}

const NONE: ReadonlySet<ShortcutActionId> = new Set()
const SEARCH: ReadonlySet<ShortcutActionId> = new Set(['search.open'])

/** Actions of a feature that is off, so no list names them. */
export function hiddenActions(
	account: { searchEnabled: boolean } | null,
): ReadonlySet<ShortcutActionId> {
	return account?.searchEnabled ? NONE : SEARCH
}

/** The catalog grouped for the shortcut list, with each action's current key; empty groups are left out. */
export function shortcutListGroups(
	bindings: ShortcutBindings,
	hidden: ReadonlySet<ShortcutActionId> = NONE,
): ShortcutListGroup[] {
	const range = kindRange(bindings)
	return SHORTCUT_GROUPS.map((group) => {
		const rows: ShortcutListRow[] = []
		for (const action of SHORTCUT_ACTIONS) {
			if (action.group !== group || hidden.has(action.id)) continue
			if (range && KIND_ACTIONS.includes(action.id)) {
				if (action.id === KIND_ACTIONS[0])
					rows.push({
						id: 'kind',
						label: m.shortcuts.kindTabs,
						keys: { range },
					})
				continue
			}
			// Actions without a key live only in Settings.
			if (bindings[action.id] === null) continue
			rows.push({
				id: action.id,
				label: m.shortcuts.actions[action.id],
				keys: { binding: bindings[action.id] },
			})
		}
		return { group, label: m.shortcuts.groups[group], rows }
	}).filter((group) => group.rows.length > 0)
}

export type ShortcutSettingsRow = {
	id: ShortcutActionId
	label: string
	/** null: the action has no key until the reader chooses one. */
	defaultBinding: string | null
	/** The key now; null when another action's custom key took the default. */
	binding: string | null
	/** The reader chose this key, so the row offers Reset. */
	changed: boolean
}

/** The catalog grouped for Settings: every action on its own row, with its key and status. */
export function shortcutSettingsGroups(
	bindings: ShortcutBindings,
	custom: CustomShortcuts,
	hidden: ReadonlySet<ShortcutActionId> = NONE,
): { group: ShortcutGroup; label: string; actions: ShortcutSettingsRow[] }[] {
	return SHORTCUT_GROUPS.map((group) => ({
		group,
		label: m.shortcuts.groups[group],
		actions: SHORTCUT_ACTIONS.filter(
			(action) => action.group === group && !hidden.has(action.id),
		).map((action) => ({
			id: action.id,
			label: m.shortcuts.actions[action.id],
			defaultBinding:
				action.defaultBinding &&
				bindingOnDevice(action.defaultBinding, primaryModifier()),
			binding: bindings[action.id],
			changed: Object.hasOwn(custom, action.id),
		})),
	})).filter((group) => group.actions.length > 0)
}

export type SequenceHintRow = {
	id: ShortcutActionId
	label: string
	key: string
}

/** The actions a pending first key leads to, with the second key of each ("g" → n New posts, …). */
export function sequenceHintRows(
	bindings: ShortcutBindings,
	step: string,
): SequenceHintRow[] {
	return SHORTCUT_ACTIONS.flatMap((action) => {
		const binding = bindings[action.id]
		if (!binding?.startsWith(`${step} `)) return []
		return [
			{
				id: action.id,
				label: m.shortcuts.actions[action.id],
				key: binding.slice(step.length + 1),
			},
		]
	})
}
