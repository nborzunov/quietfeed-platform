import { redirect } from '@sveltejs/kit'
import type { PageLoad } from './$types'

export const load: PageLoad = async ({ parent }) => {
	const { account } = await parent()
	if (!account) redirect(307, '/sign-in')
	return { account }
}
