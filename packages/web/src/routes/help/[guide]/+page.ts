import { error } from '@sveltejs/kit'
import { findGuide } from '#lib/help/guides.ts'
import type { PageLoad } from './$types'

export const load: PageLoad = ({ params }) => {
	const guide = findGuide(params.guide)
	if (!guide) error(404, 'not-found')
	return { guide }
}
