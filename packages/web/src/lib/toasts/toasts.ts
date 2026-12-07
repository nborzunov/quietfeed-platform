import { writable } from 'svelte/store'

/**
 * Toasts: the outcome of an action that the place where it was taken doesn't
 * show (DESIGN.md → Toasts). Success says what happened; an error says what
 * failed and what to do. Fields and open forms keep their own inline errors.
 */
export type ToastTone = 'success' | 'error'

export type Toast = { id: number; tone: ToastTone; message: string }

/** How long a toast stays; an error stays longer, to be read and acted on. */
export const TOAST_MS: Record<ToastTone, number> = {
	success: 4000,
	error: 8000,
}

/** At most this many show at once; the oldest goes first. */
export const MAX_TOASTS = 3

export function createToasts(
	clock: {
		set: (run: () => void, ms: number) => unknown
		clear: (timer: unknown) => void
	} = {
		set: (run, ms) => setTimeout(run, ms),
		clear: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
	},
) {
	const state = writable<Toast[]>([])
	let shown: Toast[] = []
	state.subscribe((value) => {
		shown = value
	})
	const timers = new Map<number, unknown>()
	let nextId = 1

	function stopTimer(id: number) {
		if (timers.has(id)) clock.clear(timers.get(id))
		timers.delete(id)
	}

	function startTimer(toast: Toast) {
		stopTimer(toast.id)
		timers.set(
			toast.id,
			clock.set(() => dismiss(toast.id), TOAST_MS[toast.tone]),
		)
	}

	function dismiss(id: number) {
		stopTimer(id)
		state.update((list) => list.filter((toast) => toast.id !== id))
	}

	function show(tone: ToastTone, message: string): number {
		if (!message) return 0
		// The same message again restarts its toast instead of stacking a copy.
		const same = shown.find(
			(toast) => toast.tone === tone && toast.message === message,
		)
		if (same) {
			startTimer(same)
			return same.id
		}
		const toast = { id: nextId++, tone, message }
		const kept = [...shown, toast]
		for (const old of kept.splice(0, Math.max(0, kept.length - MAX_TOASTS)))
			stopTimer(old.id)
		state.set(kept)
		startTimer(toast)
		return toast.id
	}

	return {
		subscribe: state.subscribe,
		success: (message: string) => show('success', message),
		error: (message: string) => show('error', message),
		dismiss,
		/** Hover or focus keeps a toast; letting go gives it its full time again. */
		hold(id: number, held: boolean) {
			const toast = shown.find((entry) => entry.id === id)
			if (!toast) return
			if (held) stopTimer(id)
			else startTimer(toast)
		},
	}
}

/** The app's toasts, shown by `ToastRegion` in the root layout. */
export const toasts = createToasts()
