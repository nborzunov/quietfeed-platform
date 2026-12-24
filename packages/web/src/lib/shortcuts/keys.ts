import { messages as m } from '../i18n/en.ts'
// The one runtime import from the API, allowed because the file imports nothing
// (enforced by `notifications/rules.shared.test.ts`).
import { bindingSteps } from '../../../../api/src/domain/shortcuts/shortcutCatalog.ts'

import { isAppleDevice } from './device.ts'

/** The parts of a KeyboardEvent a shortcut step reads. */
export type KeyPress = {
	key: string
	code: string
	ctrlKey: boolean
	altKey: boolean
	shiftKey: boolean
	metaKey: boolean
	isComposing: boolean
}

const IGNORED_KEYS = new Set([
	'Shift',
	'Control',
	'Alt',
	'AltGraph',
	'Meta',
	'OS',
	'CapsLock',
	'Dead',
	'Unidentified',
	'Process',
])

function baseKey(press: KeyPress): string {
	// Alt types another character on macOS ("∂" for Alt+D): read the physical letter.
	const letter = /^Key([A-Z])$/.exec(press.code)?.[1]
	if (press.altKey && letter) return letter.toLowerCase()
	// A non-Latin layout (Russian "п" on the G key) types a letter no binding
	// names: read the physical letter, as Latin layouts would type it.
	if (letter && /^\p{L}$/u.test(press.key) && !/^[a-z]$/i.test(press.key))
		return letter.toLowerCase()
	if (press.key === ' ') return 'space'
	return press.key.toLowerCase()
}

/**
 * The binding step a key press makes, in the catalog's canonical form
 * ("j", "shift+a", "?"), or null for a modifier alone or composing input.
 * Shift is dropped for printable characters, which already carry it ("?").
 */
export function eventStep(press: KeyPress): string | null {
	if (press.isComposing || IGNORED_KEYS.has(press.key)) return null
	const key = baseKey(press)
	const printable = [...key].length === 1
	const letter = printable && key.toUpperCase() !== key
	const modifiers: string[] = []
	if (press.ctrlKey) modifiers.push('ctrl')
	if (press.altKey) modifiers.push('alt')
	if (press.shiftKey && (letter || !printable)) modifiers.push('shift')
	if (press.metaKey) modifiers.push('meta')
	return [...modifiers, key].join('+')
}

/** The parts of an element that decide whether keys type into it. */
export type KeyTarget = {
	tagName: string
	type?: string
	isContentEditable: boolean
}

const NON_TEXT_INPUTS = new Set([
	'checkbox',
	'radio',
	'button',
	'submit',
	'reset',
	'range',
	'color',
	'file',
	'image',
])

/** Fields where people type: shortcuts never fire there. */
export function isTypingTarget(target: KeyTarget | null): boolean {
	if (!target) return false
	if (target.isContentEditable) return true
	if (target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true
	if (target.tagName !== 'INPUT') return false
	return !NON_TEXT_INPUTS.has((target.type ?? 'text').toLowerCase())
}

const MODIFIER_LABELS: Record<string, string> = {
	ctrl: m.shortcuts.keys.ctrl,
	alt: m.shortcuts.keys.alt,
	shift: m.shortcuts.keys.shift,
	meta: m.shortcuts.keys.meta,
}

function keyLabel(key: string, shifted: boolean): string {
	const named = m.shortcuts.keys[key as keyof typeof m.shortcuts.keys]
	if (named) return named
	if (/^f\d{1,2}$/.test(key)) return key.toUpperCase()
	// Chords show the capital they type ("Shift + A"); plain keys stay as typed.
	return shifted ? key.toUpperCase() : key
}

/** A step's modifiers then its key; "ctrl++" ends with the plus key itself. */
function stepParts(step: string): string[] {
	if (step === '+') return ['+']
	if (step.endsWith('++')) return [...step.slice(0, -2).split('+'), '+']
	return step.split('+')
}

/**
 * The keycaps of each step: "shift+a" → [["Shift", "A"]], "g n" → [["g"], ["n"]].
 * Meta shows as its key's own sign on Apple devices.
 */
export function bindingKeycaps(
	binding: string,
	apple: boolean = isAppleDevice(),
): string[][] {
	return bindingSteps(binding).map((step) => {
		const parts = stepParts(step)
		const key = parts.pop() ?? ''
		const shifted = parts.includes('shift')
		return [
			...parts.map((modifier) =>
				apple && modifier === 'meta'
					? m.shortcuts.keys.command
					: (MODIFIER_LABELS[modifier] ?? modifier),
			),
			keyLabel(key, shifted),
		]
	})
}

/** A binding as words: "Shift + A", "g then n"; "No key" without one. */
export function bindingText(binding: string | null): string {
	if (!binding) return m.shortcuts.noKey
	const [first, second] = bindingKeycaps(binding).map((step) =>
		m.shortcuts.chord(step),
	)
	if (second === undefined) return first
	return m.shortcuts.sequence(first, second)
}

/** DOM key names for `aria-keyshortcuts` (technical values, not copy). */
const ARIA_NAMES = new Map([
	['ctrl', 'Control'],
	['alt', 'Alt'],
	['shift', 'Shift'],
	['meta', 'Meta'],
	['escape', 'Escape'],
	['space', 'Space'],
	['pageup', 'PageUp'],
	['pagedown', 'PageDown'],
	['arrowup', 'ArrowUp'],
	['arrowdown', 'ArrowDown'],
	['arrowleft', 'ArrowLeft'],
	['arrowright', 'ArrowRight'],
])

/**
 * The `aria-keyshortcuts` value for a single-step binding ("Shift+A");
 * sequences have no ARIA form, so they get none.
 */
export function ariaKeyShortcuts(binding: string | null): string | undefined {
	if (!binding || bindingSteps(binding).length !== 1) return undefined
	return stepParts(binding)
		.map(
			(part) =>
				ARIA_NAMES.get(part) ??
				(part.length === 1
					? part.toUpperCase()
					: part[0].toUpperCase() + part.slice(1)),
		)
		.join('+')
}
