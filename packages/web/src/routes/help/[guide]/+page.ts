import { error } from '@sveltejs/kit'
import { findGuide } from '#lib/help/guides.ts'
import type { PageLoad } from './$types'

export const load: PageLoad = async ({ params, parent }) => {
	const { account } = await parent()
	const guide = findGuide(params.guide, account?.searchEnabled ?? false)
	if (!guide) error(404, 'not-found')
	return { guide }
}
