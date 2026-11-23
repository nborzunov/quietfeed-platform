import { locale, messages as m } from '../i18n/en.ts'
import type { DigestSummary } from '../api.ts'

export function digestTitle(digest: Pick<DigestSummary, 'frequency'>): string {
	return digest.frequency === 'weekly' ? m.digests.weekly : m.digests.daily
}

/**
 * When a Digest was delivered: the day of a daily Digest ("Monday 23 November"),
 * the covered range of a weekly one ("16–23 November"). The year shows only
 * outside the current year.
 */
export function digestDate(
	digest: Pick<DigestSummary, 'frequency' | 'periodStart' | 'periodEnd'>,
	now = new Date(),
): string {
	const start = new Date(digest.periodStart)
	const end = new Date(digest.periodEnd)
	if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return ''
	const year =
		end.getFullYear() === now.getFullYear() ? undefined : ('numeric' as const)
	if (digest.frequency === 'weekly')
		return new Intl.DateTimeFormat(locale, {
			day: 'numeric',
			month: 'long',
			year,
		}).formatRange(start, end)
	return new Intl.DateTimeFormat(locale, {
		weekday: 'long',
		day: 'numeric',
		month: 'long',
		year,
	}).format(end)
}
