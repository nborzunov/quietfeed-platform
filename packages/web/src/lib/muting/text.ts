import type { MutedBy } from '../api.ts'
import { messages as m } from '../i18n/en.ts'

/** Why a Post is muted, as its row and the open Post say it. */
export function mutedText(muted: MutedBy): string {
	return muted.reason === 'short'
		? m.muting.short
		: m.muting.mutedBy(muted.phrase)
}
