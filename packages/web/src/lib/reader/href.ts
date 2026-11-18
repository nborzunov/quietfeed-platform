import type { SourceKind } from '#lib/api.ts'

export type KindFilter = 'all' | SourceKind

export function kindFromParam(value: string | null): KindFilter {
	if (value === 'video' || value === 'podcast' || value === 'posts') return value
	return 'all'
}

export function readerHref(input: { kind: KindFilter; source?: string; post?: string }): string {
	const params = new URLSearchParams()
	if (input.kind !== 'all') params.set('kind', input.kind)
	if (input.source) params.set('source', input.source)
	if (input.post) params.set('post', input.post)
	const query = params.toString()
	if (query.length === 0) return '/'
	return `/?${query}`
}
