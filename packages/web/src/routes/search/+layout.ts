import { error, redirect } from '@sveltejs/kit'
import { getTimeline } from '#lib/api.ts'
import type { LayoutLoad } from './$types'

/** The Subscriptions the Source filter offers: read once, not on every address the search goes through. */
export const load: LayoutLoad = async ({ parent, fetch }) => {
	const { account, connection } = await parent()
	// Not knowing the account is not the same as being signed out.
	if (!account && connection) error(503, 'unavailable')
	if (!account) redirect(307, '/sign-in')
	if (!account.searchEnabled) redirect(307, '/')
	return {
		account,
		// Without them the page still searches every Source.
		feeds: await getTimeline(account.id, fetch).catch(() => []),
	}
}
