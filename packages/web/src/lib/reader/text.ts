import { locale, messages as m } from '#lib/i18n/en.ts'
import type { SourceKind } from '#lib/api.ts'

export function formatWhen(
	value: string | undefined,
	now = new Date(),
): string {
	if (!value) return ''
	const date = new Date(value)
	if (Number.isNaN(date.getTime())) return ''
	const sameYear = date.getFullYear() === now.getFullYear()
	return new Intl.DateTimeFormat(locale, {
		month: 'short',
		day: 'numeric',
		year: sameYear ? undefined : 'numeric',
	}).format(date)
}

export function formatDateTime(value: string | undefined): string {
	const date = new Date(value ?? '')
	if (!Number.isFinite(date.getTime()) || date.getTime() === 0)
		return m.notRefreshedYet
	return new Intl.DateTimeFormat(locale, {
		dateStyle: 'medium',
		timeStyle: 'short',
	}).format(date)
}

/** The full date and time, for a tooltip behind a short date: "Thursday 19 November 2026 at 08:00". */
export function formatFullDateTime(value: string | undefined): string {
	const date = new Date(value ?? '')
	if (!Number.isFinite(date.getTime())) return ''
	return new Intl.DateTimeFormat(locale, {
		dateStyle: 'full',
		timeStyle: 'short',
	}).format(date)
}

export function formatUpdated(value: string | undefined, now: number): string {
	const timestamp = Date.parse(value ?? '')
	if (!Number.isFinite(timestamp) || timestamp === 0) return m.never
	const minutes = Math.max(0, Math.floor((now - timestamp) / 60000))
	if (minutes < 1) return m.justNow
	if (minutes < 60) return m.minutesAgo(minutes)
	if (minutes < 1440) return m.hoursAgo(Math.floor(minutes / 60))
	return formatWhen(value, new Date(now))
}

/**
 * How long a Post takes, in whole minutes: "8 min", "1 h 20 min". Nothing
 * while unknown, nor for a short social Post, read whole in its row.
 */
export function postLength(post: {
	lengthSeconds?: number
	short?: boolean
}): string {
	if (!post.lengthSeconds || post.short) return ''
	const minutes = Math.max(1, Math.round(post.lengthSeconds / 60))
	return m.length(Math.floor(minutes / 60), minutes % 60)
}

/** A place in an episode, as players write it: "4:05", "1:02:03". */
export function clock(seconds: number): string {
	const whole = Math.max(0, Math.floor(seconds))
	const pad = (value: number) => String(value).padStart(2, '0')
	const minutes = Math.floor(whole / 60)
	return minutes < 60
		? `${minutes}:${pad(whole % 60)}`
		: `${Math.floor(minutes / 60)}:${pad(minutes % 60)}:${pad(whole % 60)}`
}

export function sourceHost(rssLink: string): string {
	try {
		return new URL(rssLink).hostname.replace(/^www\./, '')
	} catch {
		return rssLink
	}
}

/** A feed's address without what every address has, to tell a site's feeds apart. */
export function feedAddress(link: string): string {
	return link.replace(/^https?:\/\/(?:www\.)?/, '')
}

export function sourceTitle(
	title: string | undefined,
	rssLink: string,
): string {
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
	if (value === 'video') return m.video
	if (value === 'podcast') return m.podcast
	return m.posts
}

export function postCountLabel(count: number): string {
	return m.postCount(count)
}

export function initials(email: string): string {
	const local = email.split('@')[0] ?? ''
	const parts = local.split(/[._-]+/).filter((part) => part.length > 0)
	const first = parts[0]
	const second = parts[1]
	if (first && second)
		return `${first[0] ?? ''}${second[0] ?? ''}`.toUpperCase()
	return local.slice(0, 2).toUpperCase()
}

/** Real HTML only: people also write "<3", "a < b" and "<two>". */
const HTML_TAG =
	/<!--.*?-->|<!doctype[^>]*>|<\/?(?:[a-z]\w*[:-][\w:-]*|a|abbr|acronym|address|area|base|big|body|canvas|caption|center|circle|col|colgroup|data|datalist|dfn|dialog|dir|fieldset|frame|frameset|g|head|hgroup|html|input|ins|label|legend|line|link|map|math|menu|meta|meter|noframes|noscript|optgroup|option|output|param|path|polygon|polyline|progress|rect|rp|rt|ruby|samp|search|select|slot|template|text|textarea|title|track|tt|var|wbr|article|aside|audio|b|blockquote|br|button|cite|code|dd|del|details|div|dl|dt|em|embed|figcaption|figure|font|footer|form|h[1-6]|header|hr|i|iframe|img|kbd|li|main|mark|nav|object|ol|p|picture|pre|q|s|script|section|small|source|span|strike|strong|style|sub|summary|sup|svg|table|tbody|td|tfoot|th|thead|time|tr|u|ul|video)(?:\s[^>]*|\/)?>/gis

export function plainSnippet(value: string): string {
	const text = value
		.replace(/<!\[CDATA\[(.*?)(?:\]\]>|$)/gs, '$1')
		.replace(HTML_TAG, ' ')
		.replace(/\s+/g, ' ')
		.trim()
	// The feed parser removes CDATA's opening as a tag, not its closing, which
	// then has no brackets of the author's to close.
	const opened = text.split('[').length >= text.split(']').length
	return opened ? text : text.replace(/\s*(?:\/\/\s*)?\]\]>$/, '')
}

/**
 * The snippet a Post shows. Feeds may send HTML in theirs; a short social
 * Post's is the plain text its author typed, angle brackets included.
 */
export function postSnippet(post: {
	contentSnippet: string
	short?: boolean
}): string {
	return post.short
		? post.contentSnippet.replace(/\s+/g, ' ').trim()
		: plainSnippet(post.contentSnippet)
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
