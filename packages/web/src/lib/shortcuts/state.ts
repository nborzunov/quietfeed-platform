import { writable } from 'svelte/store'
import * as api from '../api.ts'
import { toasts } from '../toasts/toasts.ts'
import { messages as m } from '../i18n/en.ts'
// The one runtime import from the API, allowed because the file imports nothing
// (enforced by `notifications/rules.shared.test.ts`).
import {
	applyShortcutChange,
	resetShortcut,
	SEQUENCE_TIMEOUT_MS,
	shortcutAction,
	SHORTCUT_ACTIONS,
	type CustomShortcuts,
	type ShortcutActionId,
	type ShortcutBindings,
} from '../../../../api/src/domain/shortcuts/shortcutCatalog.ts'
import { shortcutBindings, showShortcutBindings } from './bindings.ts'
import { deviceBindings } from './device.ts'
import { createShortcutDispatcher } from './dispatch.ts'
import { bindingText, eventStep, type KeyPress } from './keys.ts'

export type { ShortcutActionId, ShortcutBindings }

export type ShortcutView = {
	custom: CustomShortcuts
	/** The key of every action now: defaults until the account's keys load. */
	bindings: ShortcutBindings
	/** How many actions have a key of the reader's own. */
	changedCount: number
	/** The row taking a key; `first` is a plain key waiting for a possible second. */
	recording: { action: ShortcutActionId; first: string | null } | null
	/** Why the last recorded key was refused, shown on that row. */
	refusal: { action: ShortcutActionId; message: string } | null
	/** What is saving now. */
	saving: ShortcutActionId | 'all' | null
	/** Why the last save failed. */
	message: string
	resetAllOpen: boolean
	listOpen: boolean
}

type ShortcutEffects = {
	getShortcuts: typeof api.getShortcuts
	updateShortcut: typeof api.updateShortcut
	resetShortcut: typeof api.resetShortcut
	resetAllShortcuts: typeof api.resetAllShortcuts
	setTimer: (run: () => void, ms: number) => unknown
	clearTimer: (timer: unknown) => void
}

function view(
	custom: CustomShortcuts,
): Pick<ShortcutView, 'custom' | 'bindings' | 'changedCount'> {
	return {
		custom,
		bindings: deviceBindings(custom),
		changedCount: Object.keys(custom).length,
	}
}

function actionName(id: ShortcutActionId): string {
	return m.shortcuts.actions[id]
}

/**
 * The account's keyboard shortcuts: loads them, records a new key for one
 * action (one key, a modifier chord, or two keys within a second), refuses a
 * key that is reserved or already used, and saves each change at once.
 */
export function createShortcutState(effects: Partial<ShortcutEffects> = {}) {
	const deps: ShortcutEffects = {
		getShortcuts: api.getShortcuts,
		updateShortcut: api.updateShortcut,
		resetShortcut: api.resetShortcut,
		resetAllShortcuts: api.resetAllShortcuts,
		setTimer: (run, ms) => setTimeout(run, ms),
		clearTimer: (timer) => clearTimeout(timer as number),
		...effects,
	}
	const initial = (): ShortcutView => ({
		...view({}),
		recording: null,
		refusal: null,
		saving: null,
		message: '',
		resetAllOpen: false,
		listOpen: false,
	})
	const state = writable(initial())
	let current = initial()
	state.subscribe((value) => {
		current = value
	})
	let timer: unknown = null
	// A newer load or sign-out makes older answers stale.
	let revision = 0
	// Only a sign-out (`clear`) ends a save; a reload during it does not.
	let session = 0

	function stopTimer() {
		if (timer !== null) deps.clearTimer(timer)
		timer = null
	}

	function apply(settings: api.ShortcutSettings) {
		state.update((s) => ({ ...s, ...view(settings.custom) }))
	}

	async function load() {
		const mine = ++revision
		try {
			const settings = await deps.getShortcuts()
			if (mine === revision) apply(settings)
		} catch {
			// Keys stay at their last known values; the reader still works.
		}
	}

	function refuse(action: ShortcutActionId, message: string) {
		state.update((s) => ({
			...s,
			recording: null,
			refusal: { action, message },
		}))
	}

	/** Gives `action` the key `binding`; null drops the reader's key (back to no key). */
	async function save(action: ShortcutActionId, binding: string | null) {
		if (current.saving) return
		const result =
			binding === null
				? ({ ok: true, custom: resetShortcut(current.custom, action) } as const)
				: applyShortcutChange(current.custom, action, binding)
		if (!result.ok) {
			if (result.reason === 'conflict')
				return refuse(
					action,
					m.shortcuts.conflict(
						bindingText(binding),
						actionName(result.conflictWith),
					),
				)
			if (result.reason === 'reserved')
				return refuse(action, m.shortcuts.reserved(bindingText(binding)))
			return refuse(action, m.shortcuts.invalid)
		}
		const before = current.custom
		const mine = revision
		const mySession = session
		state.update((s) => ({
			...s,
			...view(result.custom),
			recording: null,
			refusal: null,
			saving: action,
			message: '',
		}))
		try {
			const saved =
				binding !== null && Object.hasOwn(result.custom, action)
					? await deps.updateShortcut(action, binding)
					: await deps.resetShortcut(action)
			if (mine === revision) apply(saved)
		} catch (error) {
			if (mySession !== session) return
			if (mine === revision) state.update((s) => ({ ...s, ...view(before) }))
			state.update((s) => ({
				...s,
				message: api.errorMessage(error),
			}))
			// Another device changed the keys since they loaded.
			if (error instanceof api.ApiError && error.code === 'shortcut-conflict')
				await load()
		} finally {
			if (mySession === session) state.update((s) => ({ ...s, saving: null }))
		}
	}

	function commit(binding: string) {
		const recording = current.recording
		stopTimer()
		if (!recording) return
		void save(recording.action, binding)
	}

	return {
		subscribe: state.subscribe,
		load,
		/** Signed out or another account: back to the defaults. */
		clear() {
			revision += 1
			session += 1
			stopTimer()
			state.set(initial())
		},
		startRecording(action: ShortcutActionId) {
			if (current.saving) return
			stopTimer()
			state.update((s) => ({
				...s,
				recording: { action, first: null },
				refusal: null,
				message: '',
			}))
		},
		cancelRecording() {
			stopTimer()
			if (current.recording) state.update((s) => ({ ...s, recording: null }))
		},
		/** A key pressed on the row that is recording. */
		recordKey(press: KeyPress & { preventDefault: () => void }) {
			const recording = current.recording
			if (!recording) return
			const step = eventStep(press)
			if (!step) return
			press.preventDefault()
			if (step === 'escape') {
				stopTimer()
				state.update((s) => ({ ...s, recording: null }))
				return
			}
			if (recording.first) return commit(`${recording.first} ${step}`)
			// A chord or a reserved key is complete at once; a plain key waits
			// up to a second for a second key.
			const plain = !step.includes('+') || step === '+'
			const alone = applyShortcutChange(current.custom, recording.action, step)
			if (!plain || (!alone.ok && alone.reason === 'reserved'))
				return commit(step)
			state.update((s) => ({
				...s,
				recording: { action: recording.action, first: step },
			}))
			timer = deps.setTimer(() => {
				timer = null
				commit(step)
			}, SEQUENCE_TIMEOUT_MS)
		},
		/** One action back to its default key, at once (an owner-approved exception to confirming). */
		async reset(action: ShortcutActionId) {
			if (current.saving) return
			const known = shortcutAction(action)
			if (!known) return
			stopTimer()
			await save(action, known.defaultBinding)
		},
		setResetAllOpen(open: boolean) {
			state.update((s) => ({ ...s, resetAllOpen: open, message: '' }))
		},
		/** Every action back to its default key; the dialog stays open if it fails. */
		async confirmResetAll() {
			if (current.saving) return
			const mySession = session
			stopTimer()
			state.update((s) => ({
				...s,
				recording: null,
				saving: 'all',
				message: '',
			}))
			try {
				const saved = await deps.resetAllShortcuts()
				if (mySession !== session) return
				// Reset all wins over any load still on its way.
				revision += 1
				apply(saved)
				state.update((s) => ({ ...s, resetAllOpen: false, refusal: null }))
				toasts.success(m.toast.shortcutsReset)
			} catch (error) {
				if (mySession === session)
					state.update((s) => ({ ...s, message: api.errorMessage(error) }))
			} finally {
				if (mySession === session) state.update((s) => ({ ...s, saving: null }))
			}
		},
		setListOpen(open: boolean) {
			state.update((s) => ({ ...s, listOpen: open }))
		},
	}
}

/** The signed-in account's shortcuts, shared by tooltips, the list and Settings. */
export const shortcuts = createShortcutState()

export { shortcutBindings }

let bindingsNow = deviceBindings({})
let recordingNow = false
shortcuts.subscribe((s) => {
	if (s.bindings !== bindingsNow) showShortcutBindings(s.bindings)
	bindingsNow = s.bindings
	recordingNow = s.recording !== null
})

/** Elements whose keys are their own: menus, lists and dialogs. */
const OWN_KEYS =
	'[role="menu"],[role="listbox"],[role="dialog"],[role="alertdialog"]'

/** Small layers that Escape closes first: a tooltip or a popover (Filters, Notify, the bell). */
const ESCAPE_LAYERS = '[data-tooltip-content],[data-popover-content]'

function overlayHasKeys(event: KeyboardEvent): boolean {
	const target = event.target
	if (typeof document === 'undefined') return false
	if (event.key === 'Escape' && document.querySelector(ESCAPE_LAYERS))
		return true
	if (
		document.querySelector(
			'[role="dialog"][aria-modal="true"],[role="alertdialog"]',
		)
	)
		return true
	return target instanceof Element && target.closest(OWN_KEYS) !== null
}

/**
 * How long the first key of a sequence waits before the "Go to" hint shows.
 * Readers who know the keys finish the sequence sooner and never see it.
 */
export const SEQUENCE_HINT_DELAY_MS = 400

const hintStep = writable<string | null>(null)
/** The first key of a sequence whose hint is showing ("g"), or null. */
export const sequenceHint = { subscribe: hintStep.subscribe }
let hintTimer: ReturnType<typeof setTimeout> | undefined

const dispatcher = createShortcutDispatcher({
	bindings: () => bindingsNow,
	blocked: () => recordingNow,
	onPending: (step) => {
		clearTimeout(hintTimer)
		hintStep.set(null)
		if (step === null) return
		// Once the hint shows, the sequence waits for the reader to read it.
		hintTimer = setTimeout(() => {
			dispatcher.hold()
			hintStep.set(step)
		}, SEQUENCE_HINT_DELAY_MS)
	},
})

/** Closes the "Go to" hint without running anything. */
export const cancelSequence = dispatcher.cancel

/**
 * Registers a container's handlers for catalog actions until the returned
 * function is called: `useShortcuts({ 'post.next': () => … })`.
 */
export const useShortcuts = dispatcher.use

/**
 * Listens for shortcuts on the window until the returned function is called.
 * It listens while events capture, so it sees keys before open menus and
 * dialogs handle (and close on) them, and leaves keys to those.
 */
export function listenForShortcuts(): () => void {
	const onKeydown = (event: KeyboardEvent) => {
		if (overlayHasKeys(event)) return
		const target = event.target instanceof HTMLElement ? event.target : null
		dispatcher.handle({
			key: event.key,
			code: event.code,
			ctrlKey: event.ctrlKey,
			altKey: event.altKey,
			shiftKey: event.shiftKey,
			metaKey: event.metaKey,
			isComposing: event.isComposing,
			repeat: event.repeat,
			target: target && {
				tagName: target.tagName,
				type: target instanceof HTMLInputElement ? target.type : undefined,
				isContentEditable: target.isContentEditable,
			},
			preventDefault: () => event.preventDefault(),
		})
	}
	window.addEventListener('keydown', onKeydown, { capture: true })
	window.addEventListener('pointerdown', cancelSequence, { capture: true })
	return () => {
		window.removeEventListener('keydown', onKeydown, { capture: true })
		window.removeEventListener('pointerdown', cancelSequence, {
			capture: true,
		})
		cancelSequence()
	}
}

/** Every catalog action, in catalog order. */
export const shortcutActions = SHORTCUT_ACTIONS
