import type { SourceKind } from '#lib/api.ts'

export function formatWhen(value: string | undefined, now = new Date()): string {
	if (!value) return ''
	const date = new Date(value)
	if (Number.isNaN(date.getTime())) return value
	const sameYear = date.getFullYear() === now.getFullYear()
	return new Intl.DateTimeFormat(undefined, {
		month: 'short',
		day: 'numeric',
		year: sameYear ? undefined : 'numeric'
	}).format(date)
}

export function sourceHost(rssLink: string): string {
	try {
		return new URL(rssLink).hostname.replace(/^www\./, '')
	} catch {
		return rssLink
	}
}

export function sourceTitle(title: string | undefined, rssLink: string): string {
	const trimmed = title?.trim() ?? ''
	if (trimmed.length > 0) return trimmed
	return sourceHost(rssLink)
}

export function sourceKind(kind: SourceKind | undefined): SourceKind {
	if (kind === 'video' || kind === 'podcast') return kind
	return 'posts'
}

export function kindLabel(kind: SourceKind | undefined): string {
	const value = sourceKind(kind)
	if (value === 'video') return 'Video'
	if (value === 'podcast') return 'Podcast'
	return 'Posts'
}

export function postCountLabel(count: number): string {
	if (count === 1) return '1 post'
	return `${count} posts`
}

export function initials(email: string): string {
	const local = email.split('@')[0] ?? ''
	const parts = local.split(/[._-]+/).filter((part) => part.length > 0)
	const first = parts[0]
	const second = parts[1]
	if (first && second) return `${first[0] ?? ''}${second[0] ?? ''}`.toUpperCase()
	return local.slice(0, 2).toUpperCase()
}

export function plainSnippet(value: string): string {
	return value
		.replace(/<[^>]+>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
}

export function httpLink(value: string): string | null {
	try {
		const url = new URL(value)
		if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
		return url.toString()
	} catch {
		return null
	}
}
