import { redirect } from '@sveltejs/kit'
import type { PageLoad } from './$types'

export const load: PageLoad = ({ url }) => {
	const source = url.searchParams.get('rss') ?? ''
	const post = url.searchParams.get('post') ?? ''
	const params = new URLSearchParams()
	if (source.length > 0) params.set('source', source)
	if (post.length > 0) params.set('post', post)
	const query = params.toString()
	redirect(307, query.length > 0 ? `/?${query}` : '/')
}
