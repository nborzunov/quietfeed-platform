import { messages as m } from '../i18n/en.ts'
import { ADD_SOURCE_HREF } from '../reader/href.ts'

export type GuideSlug = keyof typeof m.help.guides

/** Every guide in reading order, and where a signed-in reader can act on it. */
const ACTIONS: Record<GuideSlug, string | null> = {
	'getting-started': ADD_SOURCE_HREF,
	'favorites-and-later': null,
	topics: null,
	notify: '/settings?tab=notifications',
	digests: '/settings?tab=notifications',
	shortcuts: '/settings?tab=shortcuts',
}

export type Guide = {
	slug: GuideSlug
	title: string
	summary: string
	sections: readonly {
		heading: string
		steps?: readonly string[]
		paragraphs?: readonly string[]
	}[]
	action: { label: string; href: string } | null
}

function guide(slug: GuideSlug): Guide {
	const text: Omit<Guide, 'slug' | 'action'> & { action?: string } =
		m.help.guides[slug]
	const href = ACTIONS[slug]
	return {
		slug,
		title: text.title,
		summary: text.summary,
		sections: text.sections,
		action: href && text.action ? { label: text.action, href } : null,
	}
}

export const guides: readonly Guide[] = (
	Object.keys(ACTIONS) as GuideSlug[]
).map(guide)

export function findGuide(slug: string): Guide | null {
	return guides.find((entry) => entry.slug === slug) ?? null
}
