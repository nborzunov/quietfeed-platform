import { writable } from 'svelte/store'
import * as api from '../api.ts'
import { messages as m } from '../i18n/en.ts'
import type { ImportProgressEvent } from '../realtime/events.ts'
import { sharedRealtime, type Realtime } from '../realtime/state.ts'
import { toasts } from '../toasts/toasts.ts'

/** Far above what the API accepts: a file this large is not read at all. */
const UNREADABLE_FILE_BYTES = 20_000_000

/** A picked file. */
type PickedFile = Pick<File, 'name' | 'size' | 'text'>

export type ImportState = {
	open: boolean
	/** `file`: pick one, or confirm the picked one. `report`: the latest import. */
	step: 'file' | 'report'
	fileName: string
	summary: api.ImportSummary | null
	run: api.ImportRun | null
	busy: 'reading' | 'starting' | null
	message: string
	/** Closing with a file picked but not imported asks first. */
	discarding: boolean
}

type Effects = {
	preview: typeof api.previewImport
	start: typeof api.startImport
	load: typeof api.getImport
	retry: typeof api.retryImport
	toasts: Pick<typeof toasts, 'success' | 'error'>
	realtime: Pick<Realtime, 'on' | 'onRefetch'>
}

const initial = (): ImportState => ({
	open: false,
	step: 'file',
	fileName: '',
	summary: null,
	run: null,
	busy: null,
	message: '',
	discarding: false,
})

/**
 * Importing Subscriptions from a file: the dialog's steps, the import's
 * live progress and the toast when it finishes elsewhere in the app. The signed-in
 * shell calls `connect()` once; its result releases it on sign-out.
 */
export function createImportState(overrides: Partial<Effects> = {}) {
	const deps: Effects = {
		preview: api.previewImport,
		start: api.startImport,
		load: api.getImport,
		retry: api.retryImport,
		toasts,
		realtime: {
			on: (...args) => sharedRealtime().on(...args),
			onRefetch: (...args) => sharedRealtime().onRefetch(...args),
		},
		...overrides,
	}
	const store = writable(initial())
	let current = initial()
	store.subscribe((value) => {
		current = value
	})
	const patch = (change: Partial<ImportState>) =>
		store.update((s) => ({ ...s, ...change }))
	/** The picked file's text. */
	let picked = ''
	/** The step in progress; closing, picking again or signing out drops its answer. */
	let revision = 0
	let session = 0
	let reload: () => Promise<void> = async () => {}
	/** Passes already announced, so an event and a refetch don't both do it. */
	let announced = ''

	const running = (run: api.ImportRun | null) => !!run && !run.finishedAt

	/** An import seen running has finished: its Subscriptions are new to the page. */
	function announceEnd(run: api.ImportRun) {
		const pass = `${run.id} ${run.finishedAt}`
		if (pass === announced) return
		announced = pass
		void reload()
		if (current.open && current.step === 'report') return
		const message = m.toast.imported(run)
		if (run.failed > 0 && run.subscribed + run.alreadySubscribed === 0)
			deps.toasts.error(message)
		else deps.toasts.success(message)
	}

	async function loadRun(finishing = false) {
		const mine = session
		const wasRunning = finishing || running(current.run)
		const run = await deps.load()
		if (mine !== session) return
		patch({ run })
		if (run?.finishedAt && wasRunning) announceEnd(run)
	}

	function onProgress(event: ImportProgressEvent) {
		if (event.state === 'finished') {
			void loadRun(true).catch(() => {})
			return
		}
		const { run } = current
		// Started in another tab.
		if (run?.id !== event.runId || run.finishedAt)
			return void loadRun().catch(() => {})
		const { total, done, subscribed, alreadySubscribed, failed } = event
		// A slow event must not turn the count back.
		if (done < run.done) return
		patch({
			run: { ...run, total, done, subscribed, alreadySubscribed, failed },
		})
	}

	/** Runs a step of the dialog; its failure shows in it. */
	async function step(
		busy: 'reading' | 'starting',
		work: () => Promise<Partial<ImportState>>,
	) {
		const mine = ++revision
		patch({ busy, message: '' })
		try {
			const change = await work()
			if (mine === revision) patch(change)
		} catch (error) {
			if (mine === revision) patch({ message: api.errorMessage(error) })
		} finally {
			if (mine === revision) patch({ busy: null })
		}
	}

	function close() {
		revision += 1
		picked = ''
		patch({ open: false, busy: null, discarding: false })
	}

	const report = (run: api.ImportRun): Partial<ImportState> => ({
		run,
		step: 'report',
	})

	return {
		subscribe: store.subscribe,
		connect(reloadPage: () => Promise<void>) {
			reload = reloadPage
			const stops = [
				deps.realtime.on('import.progress', onProgress),
				deps.realtime.onRefetch(() => {
					if (running(current.run)) void loadRun().catch(() => {})
				}),
			]
			return () => {
				for (const stop of stops) stop()
				session += 1
				revision += 1
				picked = ''
				store.set(initial())
			}
		},
		/** Opens on a running import's report, else on picking a file. */
		async openDialog() {
			if (current.open) return
			const { run } = current
			picked = ''
			store.set({
				...initial(),
				open: true,
				run,
				step: running(run) ? 'report' : 'file',
			})
			const mine = ++revision
			// Without it a file can still be picked; a running import refuses then.
			await loadRun().catch(() => {})
			if (mine === revision && running(current.run)) patch({ step: 'report' })
		},
		/** Escape, the overlay or ×. */
		requestClose() {
			// The import is on its way: its report opens, or its error shows.
			if (!current.open || current.busy === 'starting') return
			if (current.step === 'file' && current.summary)
				patch({ discarding: true })
			else close()
		},
		/** Leaving Settings with a picked file asks first; true when it did. */
		askBeforeLeaving() {
			if (!current.open || current.step !== 'file' || !current.summary)
				return false
			if (current.busy !== 'starting') patch({ discarding: true })
			return true
		},
		keepEditing: () => patch({ discarding: false }),
		discard: close,
		showReport() {
			if (current.run) patch({ step: 'report', message: '' })
		},
		importAnother() {
			picked = ''
			patch({ step: 'file', summary: null, fileName: '', message: '' })
		},
		async pick(file: PickedFile) {
			if (!current.open || current.busy === 'starting') return
			picked = ''
			patch({ summary: null, fileName: file.name })
			await step('reading', async () => {
				const mine = revision
				if (file.size > UNREADABLE_FILE_BYTES)
					return { message: m.errors.importTooLarge }
				const text = await file.text()
				if (mine !== revision) return {}
				const summary = await deps.preview(text)
				if (mine === revision) picked = text
				return { summary }
			})
		},
		async confirm() {
			if (!picked || current.busy) return
			await step('starting', async () => {
				const run = await deps.start(picked)
				picked = ''
				return { ...report(run), summary: null, fileName: '' }
			})
		},
		async retry() {
			if (current.busy || !current.run?.finishedAt) return
			await step('starting', async () => report(await deps.retry()))
		},
	}
}

export const subscriptionImport = createImportState()
