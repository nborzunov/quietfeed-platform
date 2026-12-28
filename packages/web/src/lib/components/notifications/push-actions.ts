import type { PushDeviceView } from '../../api.ts'

/** What Settings → Notifications → Channels asks for about Push. */
export type PushActions = {
	/** The account's Push channel: a draft, like Email; turning it on also turns on this browser. */
	onChannel: (on: boolean) => void
	/** Push in this browser; applies at once. */
	onThisBrowser: (on: boolean) => void
	onAskRemove: (device: PushDeviceView) => void
	onCancelRemove: () => void
	onConfirmRemove: () => void
	onRetry: () => void
}
