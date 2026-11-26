import { loadAccount } from '#lib/api.ts'
import type { LayoutLoad } from './$types'

export const ssr = false

export const load: LayoutLoad = async ({ fetch }) => {
	return loadAccount(fetch)
}
