import { readerHref, type KindFilter } from '../reader/href.ts'
import type { ShortcutHandlers } from './dispatch.ts'

/** Where a Settings link opens the Shortcuts tab. */
export const SHORTCUT_SETTINGS_HREF = '/settings?tab=shortcuts'

/** Shortcuts that work on every signed-in page: moving between areas and the shortcut list. */
export function appShortcuts(options: {
	navigate: (href: string) => void
	/** The Kind tab the reader shows now, kept when going back to the reader. */
	kind: () => KindFilter
	openList: () => void
}): ShortcutHandlers {
	const { navigate, kind } = options
	return {
		'go.newPosts': () => navigate(readerHref({ kind: kind() })),
		'go.favorites': () =>
			navigate(readerHref({ kind: 'all', source: 'favorite' })),
		'go.later': () => navigate(readerHref({ kind: 'all', source: 'later' })),
		'go.digests': () => navigate('/digests'),
		'go.notifications': () => navigate('/notifications'),
		'go.settings': () => navigate('/settings'),
		'help.shortcuts': options.openList,
	}
}
