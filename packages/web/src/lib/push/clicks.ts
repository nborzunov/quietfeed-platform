import { HELLO, listeningLock, openedHref } from './worker.ts'

/** Goes where a click on a push notification leads; returns the way to stop. */
export function followPushClicks(goTo: (href: string) => unknown): () => void {
	const worker = navigator.serviceWorker
	if (!worker) return () => {}
	const open = (event: MessageEvent) => {
		const href = openedHref(event.data)
		if (!href) return
		event.ports[0]?.postMessage(true)
		void goTo(href)
	}
	worker.addEventListener('message', open)
	let stop = () => {}
	const stopped = new Promise<void>((resolve) => (stop = resolve))
	const hold = (clientId: string) =>
		navigator.locks?.request(
			listeningLock(clientId),
			{ mode: 'shared' },
			() => stopped,
		)
	// `ready` never comes in a browser that hasn't turned Push on.
	void worker.ready.then(({ active }) => {
		const { port1, port2 } = new MessageChannel()
		port1.onmessage = ({ data }) => void hold(String(data))
		active?.postMessage(HELLO, [port2])
	})
	return () => {
		worker.removeEventListener('message', open)
		stop()
	}
}
