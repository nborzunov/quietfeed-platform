import { messages as m } from '../i18n/en.ts'
import { toasts } from '../toasts/toasts.ts'
import { httpLink } from './text.ts'

/** What the device offers for passing a link on; each part may be missing. */
type Device = {
	writeText?: (text: string) => Promise<void>
	share?: (data: ShareData) => Promise<void>
	canShare?: (data: ShareData) => boolean
}

type LinkedPost = { title: string; link: string }

const browser = (): Device => {
	if (typeof navigator === 'undefined') return {}
	const { clipboard } = navigator
	return {
		writeText: clipboard?.writeText.bind(clipboard),
		share: navigator.share?.bind(navigator),
		canShare: navigator.canShare?.bind(navigator),
	}
}

const shareData = ({ title, link }: LinkedPost): ShareData | null => {
	const url = httpLink(link)
	return url ? { title, url } : null
}

/** Copy link and Share: pass on a Post's original link. */
export function createPostLinks(deps: {
	device: () => Device
	toasts: Record<'success' | 'error', (message: string) => unknown>
}) {
	return {
		async copy(link: string) {
			const { writeText } = deps.device()
			try {
				if (!writeText) throw new Error('No clipboard')
				await writeText(link)
			} catch {
				deps.toasts.error(m.linkNotCopied)
				return
			}
			deps.toasts.success(m.linkCopied)
		},
		/** Whether to offer Share at all: a device without a share sheet never shows it. */
		canShare(post: LinkedPost): boolean {
			const { share, canShare } = deps.device()
			const data = shareData(post)
			return !!data && !!share && !!canShare?.(data)
		},
		async share(post: LinkedPost) {
			const data = shareData(post)
			if (!data) return
			try {
				await deps.device().share?.(data)
			} catch (error) {
				// The reader closed the share sheet.
				if (error instanceof Error && error.name === 'AbortError') return
				deps.toasts.error(m.linkNotShared)
			}
		},
	}
}

export const postLinks = createPostLinks({ device: browser, toasts })
