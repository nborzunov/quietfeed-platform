// The one runtime import from the API, allowed because the file imports nothing
// (enforced by `notifications/rules.shared.test.ts`).
import {
	bindingOnDevice,
	effectiveBindings,
	type CustomShortcuts,
	type ShortcutBindings,
} from '../../../../api/src/domain/shortcuts/shortcutCatalog.ts'

/** What `mod` means in the catalog's defaults: ⌘ on Apple devices, Ctrl elsewhere. */
export type PrimaryModifier = 'ctrl' | 'meta'

type Device = { platform?: string; userAgentData?: { platform?: string } }

export function isAppleDevice(
	device: Device | undefined = globalThis.navigator as Device | undefined,
): boolean {
	const platform = device?.userAgentData?.platform || device?.platform || ''
	return /^(mac|iphone|ipad|ipod)/i.test(platform)
}

export function primaryModifier(): PrimaryModifier {
	return isAppleDevice() ? 'meta' : 'ctrl'
}

/** The key of every action on this device: what the reader presses and sees. */
export function deviceBindings(
	custom: CustomShortcuts,
	modifier: PrimaryModifier = primaryModifier(),
): ShortcutBindings {
	const bindings = effectiveBindings(custom)
	for (const id of Object.keys(bindings) as (keyof ShortcutBindings)[]) {
		const binding = bindings[id]
		if (binding) bindings[id] = bindingOnDevice(binding, modifier)
	}
	return bindings
}
