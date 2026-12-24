import { loadAccount } from '#lib/api.ts'
import type { LayoutLoad } from './$types'

export const ssr = false

export const load: LayoutLoad = async ({ fetch, url }) => {
	// PROTOTYPE (#30), throwaway: sample data, no API or sign-in.
	if (import.meta.env.DEV && url.pathname.startsWith('/prototype/'))
		return { account: null, connection: null }
	return loadAccount(fetch)
}
