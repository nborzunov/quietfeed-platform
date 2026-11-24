import { error, redirect } from '@sveltejs/kit'
import type { PageLoad } from './$types'

export const load: PageLoad = async ({ parent, params }) => {
	const { account, connection } = await parent()
	// Not knowing the account is not the same as being signed out.
	if (!account && connection) error(503, 'unavailable')
	if (!account) redirect(307, '/sign-in')
	return { account, digestId: params.id }
}
