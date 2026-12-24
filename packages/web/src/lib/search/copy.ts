import { messages as m } from '../i18n/en.ts'
import { NEW_POSTS } from '../reader/post-list.ts'
import { searchHref } from './place.ts'

/** The step from a title filter to global search with the same words. */
export type CarryOver = {
	words: string
	href: string
	/** Global search looks inside Posts too, not only at titles. */
	searchText: boolean
}

/** Offered while a filter has words in it and global search is on. */
export function carryOver(
	filter: string,
	account: { searchEnabled: boolean; searchText: boolean } | null,
): CarryOver | null {
	const words = filter.trim()
	if (!words || !account?.searchEnabled) return null
	return {
		words,
		href: searchHref({ q: words }),
		searchText: account.searchText,
	}
}

/** What a Post list says when its title filter finds nothing: where the Post may be instead. */
export function noTitlesCopy(
	view: string,
	{ searchText }: Pick<CarryOver, 'searchText'>,
): { title: string; description: string } {
	if (view === NEW_POSTS)
		return {
			title: m.search.noTitlesInNewPosts,
			description: searchText ? m.search.maybeReadOrText : m.search.maybeRead,
		}
	return {
		title: m.search.noTitles,
		description: searchText
			? m.search.maybeTextOrElsewhere
			: m.search.maybeElsewhere,
	}
}
