import { writable } from 'svelte/store'
import * as api from '../api.ts'
import { messages as m } from '../i18n/en.ts'
import { sourceTitle } from '../reader/text.ts'
import { toasts } from '../toasts/toasts.ts'
import { EMPTY_TREE, topicOutline } from '../topics/tree.ts'

/** As the API checks it (`domain/muting/muteRule.ts`). */
export const MAX_MUTE_PHRASE_LENGTH = 100

/** `keep`: an edited rule's end stays. */
export type DurationChoice = api.MuteDuration | 'keep'

export type MuteDraft = {
	phrase: string
	field: api.MuteRule['field']
	/** A scope's key (`scopeKey`), as the form's select holds it. */
	scope: string
	duration: DurationChoice
}

export type ScopeOption = {
	value: string
	label: string
	/** How deep a Topic is nested. */
	depth: number
}

/** Where a rule can apply, besides every Subscription. */
export type ScopeOptions = {
	topics: ScopeOption[]
	subscriptions: ScopeOption[]
}

export type MuteForm = {
	open: boolean
	/** The rule being edited, or null for a new one. */
	rule: api.MuteRule | null
	draft: MuteDraft
	options: ScopeOptions
	saving: boolean
	message: string
	/** Closing with something changed asks first. */
	discarding: boolean
}

export type MutingState = {
	/** Null until Settings loads them. */
	rules: api.MuteRule[] | null
	error: string | null
	form: MuteForm
	/** The rule whose deletion is being confirmed. */
	deleting: api.MuteRule | null
	busy: boolean
}

/** A Subscription as the menus know it. */
type Followed = { rssLink: string; title?: string }

type Effects = {
	list: typeof api.listMuteRules
	create: typeof api.createMuteRule
	edit: typeof api.editMuteRule
	remove: typeof api.deleteMuteRule
	unmute: typeof api.unmutePost
	hideShorts: typeof api.setHideShorts
	markPostsUnread: typeof api.markPostsUnread
	feeds: typeof api.getTimeline
	topics: typeof api.getTopics
	toasts: Pick<typeof toasts, 'success' | 'error'>
}

const EVERYWHERE = 'all'

/** A scope as one string, for the form's select. */
export function scopeKey(scope: api.MuteScope): string {
	if (scope.kind === 'topic') return `topic:${scope.topicId ?? ''}`
	if (scope.kind === 'subscription') return `subscription:${scope.rssLink}`
	return EVERYWHERE
}

export function scopeOf(key: string): api.MuteScope {
	const value = key.slice(key.indexOf(':') + 1)
	if (key.startsWith('topic:')) return { kind: 'topic', topicId: value || null }
	if (key.startsWith('subscription:'))
		return { kind: 'subscription', rssLink: value }
	return { kind: 'all' }
}

/** Where a rule applies, in words. */
export function scopeText(
	rule: Pick<api.MuteRule, 'scope' | 'scopeName'>,
): string {
	const { scope, scopeName } = rule
	if (scope.kind === 'all') return m.muting.allSubscriptions
	if (scope.kind === 'topic')
		return scope.topicId === null
			? m.muting.deletedTopic
			: m.muting.inTopic(scopeName ?? '')
	return sourceTitle(scopeName, scope.rssLink)
}

/** One line, within the length the API takes; the space still being typed stays. */
export function cleanPhrase(text: string): string {
	const line = text.replace(/\s+/g, ' ').trimStart()
	return [...line].slice(0, MAX_MUTE_PHRASE_LENGTH).join('')
}

const emptyDraft = (scope = EVERYWHERE): MuteDraft => ({
	phrase: '',
	field: 'title',
	scope,
	duration: 'forever',
})

const closedForm = (): MuteForm => ({
	open: false,
	rule: null,
	draft: emptyDraft(),
	options: { topics: [], subscriptions: [] },
	saving: false,
	message: '',
	discarding: false,
})

const initial = (): MutingState => ({
	rules: null,
	error: null,
	form: closedForm(),
	deleting: null,
	busy: false,
})

/** The select always holds the rule's own scope, also before the rest loads or once it is gone. */
function withScope(
	options: ScopeOptions,
	key: string,
	label: string,
): ScopeOptions {
	if (key === EVERYWHERE) return options
	const group = key.startsWith('topic:') ? 'topics' : 'subscriptions'
	if (options[group].some((option) => option.value === key)) return options
	return {
		...options,
		[group]: [{ value: key, label, depth: 0 }, ...options[group]],
	}
}

/**
 * Mute rules and Hide Shorts: the rule form, which opens from Post and
 * Subscription menus and from Settings, the rule list there, unmuting a Post,
 * and their toasts. The signed-in shell calls `connect()` once; its result
 * releases it on sign-out.
 */
export function createMuting(overrides: Partial<Effects> = {}) {
	const deps: Effects = {
		list: api.listMuteRules,
		create: api.createMuteRule,
		edit: api.editMuteRule,
		remove: api.deleteMuteRule,
		unmute: api.unmutePost,
		hideShorts: api.setHideShorts,
		markPostsUnread: api.markPostsUnread,
		feeds: api.getTimeline,
		topics: api.getTopics,
		toasts,
		...overrides,
	}
	const store = writable(initial())
	let current = initial()
	store.subscribe((value) => {
		current = value
	})
	const patch = (change: Partial<MutingState>) =>
		store.update((state) => ({ ...state, ...change }))
	const patchForm = (change: Partial<MuteForm>) =>
		patch({ form: { ...current.form, ...change } })

	let userId = ''
	/** Signing out drops the answers still on their way. */
	let session = 0
	/** The form this answer is for; closing or reopening drops it. */
	let formRevision = 0
	let listRevision = 0
	let opened = emptyDraft()
	const listeners = new Set<() => unknown>()

	/** The reader's Posts changed: whoever shows them reads them again. */
	function changed() {
		for (const listener of listeners) void listener()
	}

	async function load() {
		const mine = ++listRevision
		const inSession = session
		const isLate = () => mine !== listRevision || inSession !== session
		try {
			const rules = await deps.list()
			if (!isLate()) patch({ rules, error: null })
		} catch (error) {
			if (!isLate()) patch({ error: api.errorMessage(error) })
		}
	}
	/** Settings shows the list; elsewhere nothing needs it. */
	const refreshRules = () => {
		if (current.rules) void load()
	}

	function openForm(
		draft: MuteDraft,
		rule: api.MuteRule | null,
		scopeLabel: string,
	) {
		if (current.form.open) return
		opened = draft
		const mine = ++formRevision
		const own = (options: ScopeOptions) =>
			withScope(options, draft.scope, scopeLabel)
		patch({
			form: {
				...closedForm(),
				open: true,
				rule,
				draft,
				options: own({ topics: [], subscriptions: [] }),
			},
		})
		void loadOptions().then((options) => {
			if (mine === formRevision) patchForm({ options: own(options) })
		})
	}

	/** What fails to load is left out: the rule's own scope and "all" still work. */
	async function loadOptions(): Promise<ScopeOptions> {
		const [feeds, tree] = await Promise.all([
			deps.feeds(userId).catch(() => []),
			deps.topics().catch(() => EMPTY_TREE),
		])
		return {
			topics: topicOutline(tree).map(({ topic, depth }) => ({
				value: scopeKey({ kind: 'topic', topicId: topic.id }),
				label: topic.name,
				depth,
			})),
			subscriptions: feeds
				.map(({ rssLink, feedTitle }) => ({
					value: scopeKey({ kind: 'subscription', rssLink }),
					label: sourceTitle(feedTitle, rssLink),
					depth: 0,
				}))
				.sort((a, b) => a.label.localeCompare(b.label)),
		}
	}

	function closeForm() {
		formRevision += 1
		// Its content stays while it closes; opening starts it afresh.
		patchForm({ open: false, discarding: false })
	}

	/** A write outside a form, one at a time. */
	const write = async (work: () => Promise<void>) => {
		if (!current.busy) await attempt(work)
	}

	/** Its failure is a toast. */
	async function attempt(work: () => Promise<void>) {
		const mine = session
		patch({ busy: true })
		try {
			await work()
		} catch (error) {
			if (mine === session) deps.toasts.error(api.errorMessage(error))
		} finally {
			if (mine === session) patch({ busy: false })
		}
	}

	/** Makes Posts muted at once unread again. */
	const restore = (batchId: string) =>
		attempt(async () => {
			const mine = session
			await deps.markPostsUnread(userId, batchId)
			if (mine !== session) return
			refreshRules()
			changed()
		})

	const undoOf = ({ batchId, count }: api.MutedBatch) =>
		count > 0 ? { undo: () => void restore(batchId) } : {}

	return {
		subscribe: store.subscribe,
		connect(user: string) {
			userId = user
			return () => {
				session += 1
				formRevision += 1
				userId = ''
				store.set(initial())
			}
		},
		/** Calls `listener` whenever muting changed the reader's Posts. */
		onChanged(listener: () => unknown): () => void {
			listeners.add(listener)
			return () => listeners.delete(listener)
		},
		load,
		/** A new rule, for one Subscription when opened from its menu or Post. */
		startRule(subscription?: Followed) {
			if (!subscription) return openForm(emptyDraft(), null, '')
			const { rssLink, title } = subscription
			const scope = scopeKey({ kind: 'subscription', rssLink })
			openForm(emptyDraft(scope), null, sourceTitle(title, rssLink))
		},
		editRule(rule: api.MuteRule) {
			const { phrase, field, scope } = rule
			openForm(
				{
					phrase,
					field,
					scope: scopeKey(scope),
					duration: rule.expiresAt ? 'keep' : 'forever',
				},
				rule,
				scopeText(rule),
			)
		},
		change(change: Partial<MuteDraft>) {
			if (!current.form.open || current.form.saving) return
			const draft = { ...current.form.draft, ...change }
			patchForm({
				draft: { ...draft, phrase: cleanPhrase(draft.phrase) },
				message: '',
			})
		},
		/** Escape, the overlay, × or Cancel. */
		requestClose() {
			const { form } = current
			// The rule is on its way: the form closes, or its error shows.
			if (!form.open || form.saving) return
			const draft = form.draft
			const touched = (Object.keys(opened) as (keyof MuteDraft)[]).some(
				(key) => opened[key] !== draft[key],
			)
			if (touched) patchForm({ discarding: true })
			else closeForm()
		},
		keepEditing: () => patchForm({ discarding: false }),
		discard: closeForm,
		async save() {
			const { form } = current
			if (!form.open || form.saving) return
			const { field, duration } = form.draft
			const phrase = form.draft.phrase.trim()
			if (!phrase) return patchForm({ message: m.errors.invalidMuteRule })
			const input = { phrase, field, scope: scopeOf(form.draft.scope) }
			const mine = formRevision
			patchForm({ saving: true, message: '' })
			try {
				if (form.rule) {
					await deps.edit(form.rule.id, {
						...input,
						...(duration === 'keep' ? {} : { duration }),
					})
					if (mine !== formRevision) return
					closeForm()
				} else {
					const muted = await deps.create({
						...input,
						duration: duration === 'keep' ? 'forever' : duration,
					})
					if (mine !== formRevision) return
					closeForm()
					deps.toasts.success(
						m.toast.ruleCreated(phrase, muted.count),
						undoOf(muted),
					)
				}
				refreshRules()
				changed()
			} catch (error) {
				if (mine === formRevision)
					patchForm({ saving: false, message: api.errorMessage(error) })
			}
		},
		requestDelete: (deleting: api.MuteRule) => patch({ deleting }),
		cancelDelete: () => patch({ deleting: null }),
		async confirmDelete() {
			const rule = current.deleting
			if (!rule) return
			patch({ deleting: null })
			await write(async () => {
				const mine = session
				const { unmuted } = await deps.remove(rule.id)
				if (mine !== session) return
				patch({
					rules: current.rules?.filter(({ id }) => id !== rule.id) ?? null,
				})
				deps.toasts.success(m.toast.ruleDeleted(rule.phrase, unmuted))
				changed()
			})
		},
		unmutePost: (postId: string) =>
			write(async () => {
				const mine = session
				await deps.unmute(postId)
				if (mine !== session) return
				deps.toasts.success(m.toast.postUnmuted)
				changed()
			}),
		/** Undo turns the switch off again too. */
		hideShorts({ rssLink, title }: Followed, hide: boolean): Promise<void> {
			const name = sourceTitle(title, rssLink)
			return write(async () => {
				const mine = session
				const { muted } = await deps.hideShorts(rssLink, hide)
				if (mine !== session) return
				const undo = () =>
					void attempt(async () => {
						if (muted?.count) await deps.markPostsUnread(userId, muted.batchId)
						await deps.hideShorts(rssLink, false)
						if (mine === session) changed()
					})
				if (hide)
					deps.toasts.success(m.toast.shortsHidden(name, muted?.count ?? 0), {
						undo,
					})
				else deps.toasts.success(m.toast.shortsShown(name))
				changed()
			})
		},
	}
}

export type Muting = ReturnType<typeof createMuting>

export const muting = createMuting()
