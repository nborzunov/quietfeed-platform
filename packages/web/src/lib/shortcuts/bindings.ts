import { writable, type Readable } from 'svelte/store'
// The one runtime import from the API, allowed because the file imports nothing
// (enforced by `notifications/rules.shared.test.ts`).
import {
	effectiveBindings,
	type ShortcutActionId,
	type ShortcutBindings,
} from '../../../../api/src/domain/shortcuts/shortcutCatalog.ts'

export type { ShortcutActionId, ShortcutBindings }

const bindings = writable<ShortcutBindings>(effectiveBindings({}))

/**
 * The key of every action, for display only (tooltips, menu hints). It holds
 * no workflow and no API access: `state.ts` owns the account's shortcuts and
 * writes here, so the shared `Tip` and `KeyHint` stay presentational.
 */
export const shortcutBindings: Readable<ShortcutBindings> = {
	subscribe: bindings.subscribe,
}

export function showShortcutBindings(next: ShortcutBindings): void {
	bindings.set(next)
}
