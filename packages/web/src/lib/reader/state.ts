import { writable } from 'svelte/store'
import * as api from '../api.ts'
import { messages as m } from '../i18n/en.ts'
import { readerHref, SUBSCRIPTIONS_VIEW, type KindFilter } from './href.ts'
import { cleanLink, linkCandidates, looksLikeLink } from './link.ts'
import type { NotifyChange } from '../notifications/rules.ts'
import { signOutHere } from '../push/account.ts'
import { postThumbnail } from './media.ts'
import { sourceKind, sourceTitle } from './text.ts'
import { toasts } from '../toasts/toasts.ts'

export type AddSourceState = {
	open: boolean
	link: string
	preview: api.PreviewFeed | null
	/** The feeds of a pasted page that has several, to pick from. */
	choices: api.FeedChoice[] | null
	/** The feed picked from `choices`. */
	chosen: string
	action: 'preview' | 'add' | null
	message: string
	/** The latest check started by itself after a paste, so its failure is shown quietly. */
	automatic: boolean
	/** The link came from a suggested Source; closing drops it without asking. */
	suggested: boolean
	/** Closing with a link typed asks first (DESIGN.md → Forms). */
	discarding: boolean
}

type ReaderContext = {
	account: api.Account | null
	kind: KindFilter
	source: string
	post: string
	feeds: api.TimelineFeed[]
}

type ReaderEffects = {
	preview: typeof api.previewFeed
	subscribe: typeof api.subscribeToSource
	unsubscribe: typeof api.unsubscribeFromSource
	toggleRead: typeof api.toggleRead
	toggleCollection: typeof api.toggleCollection
	refreshFeed: typeof api.refreshFeed
	/** A Post's read, Favorite or Later state changed by the reader's own action. */
	onUserPost: (
		postId: string,
		change: Partial<Pick<api.PostSummary, 'read' | 'favoriteAt' | 'laterAt'>>,
	) => void
	/** A Subscription ended (its Posts leave New posts). */
	onUnsubscribed: (rssLink: string) => void
	/** A Subscription was saved, before its Post list opens. */
	onSubscribed: (rssLink: string) => void
	/** A manual refresh succeeded and the page data is fresh: look for new Posts. */
	onRefreshed: () => void
	updateNotify: typeof api.updateSubscriptionNotify
	signOut: () => Promise<unknown>
	navigate: (href: string, options?: { reset: boolean }) => Promise<void>
	reload: () => Promise<void>
	fetchArtwork: (source: string) => Promise<string | undefined>
}

async function fetchArtwork(source: string): Promise<string | undefined> {
	const endpoint = new URL('https://open.spotify.com/oembed')
	endpoint.searchParams.set('url', source)
	const response = await fetch(endpoint)
	const body: unknown = response.ok ? await response.json() : null
	if (typeof body !== 'object' || body === null || !('thumbnail_url' in body))
		return
	if (typeof body.thumbnail_url === 'string') return body.thumbnail_url
}

/** How long saving a Subscription may take before the reader gets an error. */
const SAVE_TIMEOUT_MS = 30_000

/** The answer is about the link, not a Source that is down or a limit. */
const wrongLink = (error: unknown) =>
	error instanceof api.ApiError &&
	error.status >= 400 &&
	error.status < 500 &&
	error.status !== 429 &&
	error.code !== 'source-unavailable'

function emptyAdd(open = false): AddSourceState {
	return {
		open,
		link: '',
		preview: null,
		choices: null,
		chosen: '',
		action: null,
		message: '',
		automatic: false,
		suggested: false,
		discarding: false,
	}
}

/** Owns reader workflows; views observe values and dispatch user actions. */
export function createReaderState(
	context: () => ReaderContext,
	effects: Pick<ReaderEffects, 'navigate' | 'reload'> & Partial<ReaderEffects>,
) {
	const deps: ReaderEffects = {
		preview: api.previewFeed,
		subscribe: api.subscribeToSource,
		unsubscribe: api.unsubscribeFromSource,
		toggleRead: api.toggleRead,
		toggleCollection: api.toggleCollection,
		refreshFeed: api.refreshFeed,
		onUserPost: () => {},
		onUnsubscribed: () => {},
		onSubscribed: () => {},
		onRefreshed: () => {},
		updateNotify: api.updateSubscriptionNotify,
		signOut: () => signOutHere(),
		fetchArtwork,
		...effects,
	}
	const state = writable({
		now: Date.now(),
		add: emptyAdd(),
		busy: false,
		signingOut: false,
		message: '',
		artwork: undefined as string | undefined,
	})
	let current: Parameters<typeof state.set>[0]
	// Keep action guards synchronous, independent of when views render updates.
	state.subscribe((value) => {
		current = value
	})
	const timer =
		typeof window === 'undefined'
			? undefined
			: setInterval(
					() => state.update((s) => ({ ...s, now: Date.now() })),
					1000,
				)
	let addRevision = 0
	/** A Subscription is on its way to the API. */
	let saving = false
	let artworkRevision = 0
	let disposed = false
	const patchAdd = (patch: Partial<AddSourceState>) =>
		state.update((s) => ({ ...s, add: { ...s.add, ...patch } }))
	const active = (revision: number) =>
		!disposed && current.add.open && revision === addRevision

	function setAddOpen(open: boolean) {
		if (disposed || open === current.add.open) return
		addRevision += 1
		state.update((s) => ({ ...s, add: emptyAdd(open) }))
	}

	function setAddLink(link: string) {
		if (disposed) return
		addRevision += 1
		patchAdd({
			link,
			preview: null,
			choices: null,
			chosen: '',
			message: '',
			action: null,
			automatic: false,
			suggested: false,
		})
	}

	/** A pasted link is checked at once; typing and editing never start a check. */
	async function pasteAddLink(text: string) {
		const link = cleanLink(text)
		setAddLink(link)
		if (!looksLikeLink(link)) return
		patchAdd({ automatic: true })
		await addSource('preview', text)
	}

	/** Opens Add a subscription on a Source the reader picked from the suggestions. */
	async function addSuggested(link: string) {
		setAddOpen(true)
		setAddLink(link)
		patchAdd({ suggested: true })
		await addSource('preview')
	}

	/** The reader asked for the check: from here its failure is a real error. */
	async function previewSource() {
		if (disposed) return
		patchAdd({ automatic: false })
		await addSource('preview')
	}

	/**
	 * Finds the Source the text means, trying each link it can be read as. When
	 * none leads anywhere, the first answer is about the likeliest link.
	 */
	async function findSource(userId: string, text: string, revision: number) {
		let first: unknown
		for (const link of linkCandidates(text)) {
			try {
				return { link, answer: await deps.preview(userId, link) }
			} catch (error) {
				first ??= error
				if (!wrongLink(error) || !active(revision)) break
			}
		}
		throw first
	}

	/** Saves the Subscription; a connection that stalls ends in an error. */
	async function save(userId: string, rssLink: string) {
		let timer: ReturnType<typeof setTimeout> | undefined
		saving = true
		try {
			return await Promise.race([
				deps.subscribe(userId, rssLink),
				new Promise<never>((_, reject) => {
					timer = setTimeout(
						() => reject(new api.ApiError(0, 'unreachable')),
						SAVE_TIMEOUT_MS,
					)
				}),
			])
		} finally {
			clearTimeout(timer)
			saving = false
		}
	}

	const found = (answer: api.PreviewAnswer): Partial<AddSourceState> =>
		'choices' in answer ? { choices: answer.choices } : { preview: answer }

	/** Previews one of the feeds a page offers; the others stay to pick from. */
	async function chooseFeed(chosen: string) {
		const account = context().account
		if (disposed || saving || !account || !current.add.choices) return
		const revision = ++addRevision
		patchAdd({
			chosen,
			action: 'preview',
			preview: null,
			message: '',
			automatic: false,
		})
		try {
			const answer = await deps.preview(account.id, chosen)
			if (active(revision)) patchAdd(found(answer))
		} catch (error) {
			if (active(revision)) patchAdd({ message: api.errorMessage(error) })
		} finally {
			if (active(revision)) patchAdd({ action: null })
		}
	}

	async function addSource(action: 'preview' | 'add', text = current.add.link) {
		const account = context().account
		// A Source already found keeps the link it was found by.
		const link = action === 'add' ? text.trim() : cleanLink(text)
		if (
			disposed ||
			!account ||
			!current.add.open ||
			current.add.action ||
			(action === 'add' && !current.add.preview)
		)
			return
		// The form opts out of browser validation, so an empty link gets the inline error.
		if (!link) {
			patchAdd({ message: m.errors.invalidLink })
			return
		}
		const revision = ++addRevision
		const cached = current.add.preview
		patchAdd({
			link,
			action,
			message: '',
			...(action === 'preview'
				? { preview: null, choices: null, chosen: '' }
				: { automatic: false }),
		})
		try {
			if (action === 'preview' || !cached) {
				const { link, answer } = await findSource(account.id, text, revision)
				if (active(revision)) patchAdd({ link, ...found(answer) })
				return
			}
			const preview = cached
			const subscribed = await save(account.id, preview.rssLink)
			if (!disposed) deps.onSubscribed(subscribed.rssLink)
			if (!active(revision)) return
			await deps.navigate(
				readerHref({
					kind: sourceKind(preview.kind),
					source: subscribed.rssLink,
				}),
			)
			if (!active(revision)) return
			setAddOpen(false)
			toasts.success(
				m.toast.subscribed(sourceTitle(preview.feedTitle, subscribed.rssLink)),
			)
		} catch (error) {
			if (active(revision)) patchAdd({ message: api.errorMessage(error) })
		} finally {
			if (active(revision)) patchAdd({ action: null })
		}
	}

	/** The answer came too late: the page closed, or another tab signed in as someone else. */
	const isLate = (account: api.Account) =>
		disposed || context().account?.id !== account.id

	/** Runs a write; its failure, and its success when given, become a toast (DESIGN.md → Toasts). */
	async function mutate(work: () => Promise<void>, success?: () => string) {
		if (disposed || current.busy) return
		state.update((s) => ({ ...s, busy: true, message: '' }))
		try {
			await work()
			if (!disposed && success) toasts.success(success())
		} catch (error) {
			if (disposed) return
			const message = api.errorMessage(error)
			state.update((s) => ({ ...s, message }))
			toasts.error(message)
		} finally {
			if (!disposed) state.update((s) => ({ ...s, busy: false }))
		}
	}

	return {
		subscribe: state.subscribe,
		setAddOpen,
		setAddLink,
		pasteAddLink,
		addSuggested,
		/** Escape, the overlay or ×: with a link typed it asks before dropping it. */
		requestCloseAdd() {
			if (disposed || !current.add.open) return
			// A Subscription being saved finishes first: its list opens, or its error shows.
			if (saving) return
			if (current.add.action === 'add') return setAddOpen(false)
			if (current.add.link.trim() && !current.add.suggested)
				patchAdd({ discarding: true })
			else setAddOpen(false)
		},
		keepAdding() {
			if (!disposed) patchAdd({ discarding: false })
		},
		discardAdd() {
			setAddOpen(false)
		},
		previewSource,
		chooseFeed,
		subscribeToSource: () => addSource('add'),
		async selectKind(next: string) {
			if (disposed || !['all', 'posts', 'video', 'podcast'].includes(next))
				return
			const { kind, source, post, feeds } = context()
			if (next === kind) return
			const selected = feeds.find((feed) => feed.rssLink === source)
			const keep =
				source === 'favorite' ||
				source === 'later' ||
				source === SUBSCRIPTIONS_VIEW ||
				(selected && (next === 'all' || sourceKind(selected.kind) === next))
			await mutate(() =>
				deps.navigate(
					readerHref({
						kind: next as KindFilter,
						source: keep ? source : undefined,
						post: keep ? post : undefined,
					}),
					{ reset: false },
				),
			)
		},
		async unsubscribe(rssLink: string) {
			const { account, feeds } = context()
			if (!account) return
			const feed = feeds.find((entry) => entry.rssLink === rssLink)
			const name = sourceTitle(feed?.feedTitle, rssLink)
			await mutate(
				async () => {
					await deps.unsubscribe(account.id, rssLink)
					if (disposed) return
					deps.onUnsubscribed(rssLink)
					const { source, kind } = context()
					if (source === rssLink) await deps.navigate(readerHref({ kind }))
					else await deps.reload()
				},
				() => m.toast.unsubscribed(name),
			)
		},
		async changeNotify(rssLink: string, change: NotifyChange) {
			await mutate(async () => {
				await deps.updateNotify({ rssLink, ...change })
				if (!disposed) await deps.reload()
			})
		},
		async refresh() {
			const { account, source, feeds } = context()
			if (!account) return
			const feed = feeds.find((entry) => entry.rssLink === source)
			await mutate(
				async () => {
					try {
						await deps.refreshFeed(account.id, source)
					} finally {
						if (!disposed) await deps.reload()
					}
					if (!disposed) deps.onRefreshed()
				},
				() => m.toast.refreshed(sourceTitle(feed?.feedTitle, source)),
			)
		},
		async toggleCollection(postId: string, collection: 'favorite' | 'later') {
			const account = context().account
			if (!account) return
			await mutate(async () => {
				const marks = await deps.toggleCollection(
					account.id,
					postId,
					collection,
				)
				if (isLate(account)) return
				deps.onUserPost(postId, {
					favoriteAt: marks.favoriteAt ?? undefined,
					laterAt: marks.laterAt ?? undefined,
				})
				await deps.reload()
			})
		},
		async toggleRead(postId = context().post) {
			const account = context().account
			if (!account || !postId) return
			await mutate(async () => {
				const { read } = await deps.toggleRead(account.id, postId)
				if (isLate(account)) return
				deps.onUserPost(postId, { read })
				await deps.reload()
			})
		},
		async retryPosts() {
			await mutate(() => deps.reload())
		},
		async signOut() {
			if (disposed || current.signingOut) return
			state.update((s) => ({ ...s, signingOut: true, message: '' }))
			try {
				await deps.signOut()
				if (!disposed) await deps.reload()
			} catch (error) {
				if (disposed) return
				const message = api.errorMessage(error)
				state.update((s) => ({ ...s, message }))
				toasts.error(message)
			} finally {
				if (!disposed) state.update((s) => ({ ...s, signingOut: false }))
			}
		},
		async loadArtwork(
			source: string,
			kind: api.SourceKind | undefined,
			items: api.FeedItem[],
		) {
			const revision = ++artworkRevision
			if (disposed) return
			state.update((s) => ({ ...s, artwork: undefined }))
			if (
				kind !== 'podcast' ||
				!source ||
				!items.some((item) => !item.imageUrl)
			)
				return
			try {
				const image =
					postThumbnail(await deps.fetchArtwork(source), '', '') ?? undefined
				if (!disposed && revision === artworkRevision)
					state.update((s) => ({ ...s, artwork: image }))
			} catch {
				/* Artwork is optional; keep the regular fallback. */
			}
		},
		dispose() {
			clearInterval(timer)
			disposed = true
			addRevision += 1
			artworkRevision += 1
		},
	}
}
