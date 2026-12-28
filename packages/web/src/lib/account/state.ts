import { writable } from 'svelte/store'
import {
	deleteAccount,
	downloadAccountExport,
	errorMessage,
	type AccountExportKind,
} from '../api.ts'
import { sourcesSavedAsLinks } from './subscriptions-file.ts'

/** Mirrors the API rule: the owner retypes their email, ignoring case and surrounding space. */
export function confirmsEmail(typed: string, email: string): boolean {
	const expected = email.trim().toLowerCase()
	if (!expected) return false
	return typed.trim().toLowerCase() === expected
}

/** Account export and erasure workflows, independent of Settings rendering. */
export function createAccountState(effects: {
	email: string
	save: (blob: Blob, filename: string) => void
	onDeleted: () => Promise<void>
	download?: typeof downloadAccountExport
	linksIn?: typeof sourcesSavedAsLinks
	erase?: typeof deleteAccount
}) {
	const download = effects.download ?? downloadAccountExport
	const linksIn = effects.linksIn ?? sourcesSavedAsLinks
	const erase = effects.erase ?? deleteAccount
	const state = writable({
		downloading: undefined as AccountExportKind | undefined,
		exportMessage: '',
		/** Sources the last subscriptions export holds as links, for want of a feed. */
		exportedAsLinks: [] as string[],
		deleteOpen: false,
		confirmation: '',
		deleting: false,
		deleteMessage: '',
	})
	let current: Parameters<typeof state.set>[0]
	state.subscribe((value) => {
		current = value
	})
	let disposed = false

	return {
		subscribe: state.subscribe,
		async download(kind: AccountExportKind) {
			if (disposed || current.downloading) return
			state.update((s) => ({
				...s,
				downloading: kind,
				exportMessage: '',
				exportedAsLinks: kind === 'subscriptions' ? [] : s.exportedAsLinks,
			}))
			try {
				const file = await download(kind)
				if (disposed) return
				effects.save(file.blob, file.filename)
				if (kind !== 'subscriptions') return
				const exportedAsLinks = await linksIn(file.blob)
				if (!disposed) state.update((s) => ({ ...s, exportedAsLinks }))
			} catch (error) {
				if (!disposed)
					state.update((s) => ({ ...s, exportMessage: errorMessage(error) }))
			} finally {
				if (!disposed) state.update((s) => ({ ...s, downloading: undefined }))
			}
		},
		setDeleteOpen(open: boolean) {
			if (disposed || current.deleting) return
			// Clear on open, not on close: the dialog still shows while it
			// animates out (DESIGN.md → Dialogs keep their content while closing).
			state.update((s) =>
				open
					? { ...s, deleteOpen: true, confirmation: '', deleteMessage: '' }
					: { ...s, deleteOpen: false },
			)
		},
		setConfirmation(confirmation: string) {
			if (disposed || current.deleting) return
			state.update((s) => ({ ...s, confirmation, deleteMessage: '' }))
		},
		async confirmDelete() {
			if (disposed || current.deleting) return
			if (!confirmsEmail(current.confirmation, effects.email)) return
			state.update((s) => ({ ...s, deleting: true, deleteMessage: '' }))
			try {
				await erase(current.confirmation)
			} catch (error) {
				if (!disposed)
					state.update((s) => ({
						...s,
						deleting: false,
						deleteMessage: errorMessage(error),
					}))
				return
			}
			if (disposed) return
			await effects.onDeleted()
		},
		dispose() {
			disposed = true
		},
	}
}
