// The one runtime import from the API, allowed because the file imports nothing
// (enforced by `notifications/rules.shared.test.ts`).
import {
	SEQUENCE_TIMEOUT_MS,
	SHORTCUT_ACTIONS,
	shortcutAction,
	typesNothing,
	type ShortcutActionEntry,
	type ShortcutActionId,
	type ShortcutBindings,
} from '../../../../api/src/domain/shortcuts/shortcutCatalog.ts'
import {
	eventStep,
	isTypingTarget,
	type KeyPress,
	type KeyTarget,
} from './keys.ts'

/**
 * A handler runs its action, or returns false to decline the key: it then
 * keeps its browser default (Space presses the focused button, say).
 */
export type ShortcutHandler = () => void | boolean

export type ShortcutHandlers = Partial<
	Record<ShortcutActionId, ShortcutHandler>
>

/** The parts of a KeyboardEvent the dispatcher reads. */
export type ShortcutKeyEvent = KeyPress & {
	repeat: boolean
	target: KeyTarget | null
	preventDefault: () => void
}

/**
 * Turns key presses into catalog actions and runs the handler that the
 * container owning the action registered. Containers register with `use`
 * (newest first), so a page and an overlay can answer the same key in turn.
 */
export function createShortcutDispatcher(options: {
	bindings: () => ShortcutBindings
	/** True while keys belong to something else: a dialog or menu, or recording a key. */
	blocked: () => boolean
	/** The first key of a sequence was pressed (its step), or the sequence ended (null). */
	onPending?: (step: string | null) => void
	now?: () => number
}) {
	const now = options.now ?? (() => Date.now())
	const layers: ShortcutHandlers[] = []
	/** The first key of a sequence; `held` waits for the second key without a time limit. */
	let pending: { step: string; at: number; held: boolean } | null = null

	function setPending(next: typeof pending) {
		pending = next
		options.onPending?.(next?.step ?? null)
	}

	function handlerFor(id: ShortcutActionId): ShortcutHandler | undefined {
		for (let index = layers.length - 1; index >= 0; index -= 1) {
			const handler = layers[index][id]
			if (handler) return handler
		}
		return undefined
	}

	function actionFor(binding: string): ShortcutActionId | undefined {
		const bindings = options.bindings()
		return SHORTCUT_ACTIONS.find((action) => bindings[action.id] === binding)
			?.id
	}

	/** The action a step runs in a text field: only one whose key types nothing there. */
	function actionWhileTyping(step: string): ShortcutActionId | undefined {
		const id = typesNothing(step) ? actionFor(step) : undefined
		const action: ShortcutActionEntry | undefined = id && shortcutAction(id)
		return action?.whileTyping ? id : undefined
	}

	function startsSequence(step: string): boolean {
		const bindings = options.bindings()
		return SHORTCUT_ACTIONS.some((action) => {
			const binding = bindings[action.id]
			return (
				binding?.startsWith(`${step} `) === true &&
				handlerFor(action.id) !== undefined
			)
		})
	}

	function run(id: ShortcutActionId | undefined, event: ShortcutKeyEvent) {
		const handler = id && handlerFor(id)
		if (!handler || handler() === false) return false
		event.preventDefault()
		return true
	}

	return {
		/** Registers handlers until the returned function is called. */
		use(handlers: ShortcutHandlers): () => void {
			layers.push(handlers)
			return () => {
				const index = layers.lastIndexOf(handlers)
				if (index >= 0) layers.splice(index, 1)
			}
		},
		/** Handles one keydown; true when it ran an action or began a sequence. */
		handle(event: ShortcutKeyEvent): boolean {
			if (event.repeat || options.blocked()) return false
			const step = eventStep(event)
			if (!step) return false
			if (isTypingTarget(event.target))
				return run(actionWhileTyping(step), event)
			const time = now()
			const first = pending
			if (first) setPending(null)
			if (first && (first.held || time - first.at <= SEQUENCE_TIMEOUT_MS)) {
				if (run(actionFor(`${first.step} ${step}`), event)) return true
				// Escape only closes the "Go to" hint that a held sequence shows.
				if (first.held && step === 'escape') {
					event.preventDefault()
					return true
				}
			}
			if (startsSequence(step)) {
				setPending({ step, at: time, held: false })
				event.preventDefault()
				return true
			}
			return run(actionFor(step), event)
		},
		/** Keeps a pending sequence open until the next key (while its hint shows). */
		hold() {
			if (pending) pending = { ...pending, held: true }
		},
		/** Ends a pending sequence without running anything (a click elsewhere). */
		cancel() {
			if (pending) setPending(null)
		},
	}
}
