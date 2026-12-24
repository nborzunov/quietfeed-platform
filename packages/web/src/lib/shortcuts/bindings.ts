import { writable, type Readable } from 'svelte/store'
import type {
	ShortcutActionId,
	ShortcutBindings,
} from '../../../../api/src/domain/shortcuts/shortcutCatalog.ts'
import { deviceBindings } from './device.ts'

export type { ShortcutActionId, ShortcutBindings }

const bindings = writable<ShortcutBindings>(deviceBindings({}))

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
