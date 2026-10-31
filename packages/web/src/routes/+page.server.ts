import type { Actions, PageServerLoad } from './$types'

const API_URL = 'http://localhost:3000'
const userId = 'user1'


export const load: PageServerLoad = async ({ fetch }) => {
	try {
		const response = await fetch(`${API_URL}/feed?userId=${userId}`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
		})

		if (!response.ok) {
			console.log(response)
			return { api: { ok: false, status: response.status } }
		}

		const body: { ok: boolean, feeds: Array<{lastFetchAt: string, feedTitle: string }> } = await response.json()
		return { api: { ok: body.ok, status: response.status, feeds: body.feeds } }
	} catch {
		return { api: { ok: false, status: 0 } }
	}
}

export const actions = {
	default: async ({ request, fetch }) => {
		const data = await request.formData()
		const rssLink = data.get('rssLink')
		const url = typeof rssLink === 'string' ? rssLink : ''

		try {
			const response = await fetch(`${API_URL}/feed`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ rssLink, userId })
			})

			console.log(response)

			if (!response.ok) {
				return { ok: false, status: response.status }
			}

			const body: { ok: boolean; } = await response.json()
			return { ok: body.ok, status: response.status }
		} catch {
			return { ok: false, status: 0 }
		}
	}
} satisfies Actions
