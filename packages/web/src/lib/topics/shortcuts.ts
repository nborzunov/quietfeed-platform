import type { ShortcutHandlers } from '../shortcuts/dispatch.ts'

/** What the Topic shortcuts read when their key is pressed. */
export type TopicShortcutView = {
	/** The Topic row that has keyboard focus. */
	focusedTopicId: string | null
	/** The open Topic's Post list. */
	openTopicId: string | null
	/** The Topic holding the open Subscription. */
	openFeedTopicId: string | null
	showTopics: boolean
}

export type TopicShortcutActions = {
	toggle: (topicId: string) => void
	setShowTopics: (showTopics: boolean) => void
	openStructure: (topicId: string | null) => void
}

/**
 * `x` expands or collapses the focused Topic row, else the open Topic, else
 * the Topic of the open Subscription; `t` turns Show Topics on or off; `e`
 * opens the structure dialog on the open Topic.
 */
export function topicShortcuts(
	view: () => TopicShortcutView,
	actions: TopicShortcutActions,
): ShortcutHandlers {
	return {
		'topics.toggle': () => {
			const { focusedTopicId, openTopicId, openFeedTopicId, showTopics } =
				view()
			const topicId = focusedTopicId ?? openTopicId ?? openFeedTopicId
			if (showTopics && topicId) actions.toggle(topicId)
		},
		'topics.show': () => actions.setShowTopics(!view().showTopics),
		'topics.organize': () => actions.openStructure(view().openTopicId),
	}
}
