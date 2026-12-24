import type { PostSummary } from '../api.ts'
import { openPostShortcuts, step } from '../reader/shortcuts.ts'
import type { ShortcutHandlers } from '../shortcuts/dispatch.ts'

/** What the search page shows now, as the shortcuts see it. */
type SearchShortcutView = {
	post: string
	/** The Post opened last: the next key continues from its row. */
	focusPostId: string
	items: PostSummary[]
	openPost: Pick<PostSummary, 'postId' | 'link'> | null
	hasMore: boolean
	busy: boolean
}

/** The reader's Post keys, on the search page's results. */
export function searchShortcuts(
	view: () => SearchShortcutView,
	actions: Parameters<typeof openPostShortcuts>[1] & {
		openPost: (postId: string) => void
		closePost: () => void
		loadMore: () => void
	},
): ShortcutHandlers {
	const move = (by: 1 | -1) => {
		const { items, post, focusPostId, hasMore } = view()
		const selected = post || focusPostId
		const index = items.findIndex((item) => item.postId === selected)
		const next = step(items, index, by)
		if (next) actions.openPost(next.postId)
		else if (by === 1 && hasMore && items.length > 0) actions.loadMore()
	}
	return {
		...openPostShortcuts(view, actions),
		'post.next': () => move(1),
		'post.previous': () => move(-1),
		'post.close': actions.closePost,
	}
}
