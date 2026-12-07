import type { Attachment } from 'svelte/attachments'
import { toastClass } from '../reader/styles.ts'
import type { TreeDrag } from './drag.ts'
import type { DropRow } from './drop.ts'

type Point = { clientX: number; clientY: number }
type Row = { key: string; model: () => DropRow }

const holdMs = 350
const touchSlop = 10
const scrollEdge = 40
const rowSelector = '[data-topic-drag-row]'

/** The menu surface under the pointer, with the appearance of the source row. */
function lift(source: HTMLElement, point: Point) {
	const document = source.ownerDocument
	const rect = source.getBoundingClientRect()
	const preview = document.createElement('div')
	preview.className = `${toastClass} pointer-events-none fixed top-0 left-0 z-50 translate-x-2 translate-y-2`
	preview.style.width = `${rect.width}px`
	preview.setAttribute('aria-hidden', 'true')
	preview.dataset.topicDragPreview = ''
	preview.inert = true
	const copy = source.cloneNode(true) as HTMLElement
	copy.classList.remove('tree-indent', 'motion-rise')
	copy.removeAttribute('id')
	copy.querySelectorAll('[id]').forEach((child) => child.removeAttribute('id'))
	preview.append(copy)
	document.body.append(preview)
	const offsetX = point.clientX - rect.left
	const move = ({ clientX, clientY }: Point) => {
		// Keep the drop target visible above the lifted row.
		preview.style.transform = `translate(${clientX - offsetX}px, ${clientY}px)`
	}
	move(point)
	return { move, destroy: () => preview.remove() }
}

function scrollParent(list: HTMLElement): HTMLElement | null {
	for (let parent = list.parentElement; parent; parent = parent.parentElement)
		if (['auto', 'scroll'].includes(getComputedStyle(parent).overflowY))
			return parent
	return null
}

/** Shares the same drag targets and preview between mouse and press-and-hold touch. */
export function createTreeDragInput(drag: TreeDrag) {
	const rows = new WeakMap<HTMLElement, Row>()

	const over = (element: HTMLElement, row: Row, { clientY }: Point) => {
		const box = element.getBoundingClientRect()
		return drag.over(row.model(), row.key, clientY - box.top, box.height)
	}

	function row(model: () => DropRow, key: string): Attachment<HTMLElement> {
		return (element) => {
			const listeners = new AbortController()
			const { signal } = listeners
			const entry = { key, model }
			rows.set(element, entry)
			let endNative: (() => void) | undefined
			element.addEventListener(
				'dragstart',
				(event) => {
					if (!element.draggable || !event.dataTransfer) {
						event.preventDefault()
						return
					}
					drag.start(model())
					event.dataTransfer.setData('text/plain', key)
					event.dataTransfer.effectAllowed = 'move'
					// The DOM preview tracks the pointer; suppress a second, native preview.
					const blank = element.ownerDocument.createElement('canvas')
					blank.width = blank.height = 1
					event.dataTransfer.setDragImage(blank, 0, 0)
					const preview = lift(element, event)
					const track = new AbortController()
					element.ownerDocument.addEventListener('dragover', preview.move, {
						signal: track.signal,
						capture: true,
					})
					endNative = () => {
						track.abort()
						preview.destroy()
						drag.end()
					}
				},
				{ signal },
			)
			element.addEventListener(
				'dragover',
				(event) => {
					if (!over(element, entry, event)) return
					event.preventDefault()
					event.stopPropagation()
				},
				{ signal },
			)
			element.addEventListener(
				'drop',
				(event) => {
					event.preventDefault()
					event.stopPropagation()
					drag.drop(model())
				},
				{ signal },
			)
			element.addEventListener('dragend', () => endNative?.(), { signal })
			return () => {
				listeners.abort()
				rows.delete(element)
				endNative?.()
			}
		}
	}

	const list: Attachment<HTMLElement> = (element) => {
		const listeners = new AbortController()
		const { signal } = listeners
		let pending: {
			id: number
			start: Point
			timer: ReturnType<typeof setTimeout>
		} | null = null
		let active: {
			preview: ReturnType<typeof lift>
			point: Point
			scroller: HTMLElement | null
		} | null = null
		let scrollFrame = 0

		function targetAt({ clientX, clientY }: Point) {
			const hit = element.ownerDocument.elementFromPoint(clientX, clientY)
			if (!hit || !element.contains(hit)) return undefined
			const target = hit.closest<HTMLElement>(rowSelector)
			const row = target && rows.get(target)
			if (!row) return null
			return { target, row }
		}
		function track(point: Point) {
			const destination = targetAt(point)
			if (destination) over(destination.target, destination.row, point)
			else drag.overList()
			return destination
		}
		function scroll() {
			if (!active?.scroller) return
			const { scroller, point } = active
			const { top, bottom, left, right } = scroller.getBoundingClientRect()
			if (
				point.clientX >= left &&
				point.clientX <= right &&
				point.clientY >= top &&
				point.clientY <= bottom
			) {
				const nearTop = Math.max(0, scrollEdge - (point.clientY - top))
				const nearBottom = Math.max(0, scrollEdge - (bottom - point.clientY))
				const before = scroller.scrollTop
				scroller.scrollTop += (nearBottom - nearTop) / 4
				if (scroller.scrollTop !== before) track(point)
			}
			scrollFrame = requestAnimationFrame(scroll)
		}
		function reset() {
			if (pending) clearTimeout(pending.timer)
			pending = null
			if (active) {
				cancelAnimationFrame(scrollFrame)
				active.preview.destroy()
				active = null
				drag.end()
			}
		}
		element.addEventListener(
			'dragover',
			(event) => {
				if (drag.overList()) event.preventDefault()
			},
			{ signal },
		)
		element.addEventListener(
			'drop',
			(event) => {
				event.preventDefault()
				drag.drop(null)
			},
			{ signal },
		)
		element.addEventListener(
			'touchstart',
			(event) => {
				if (event.touches.length !== 1) {
					reset()
					return
				}
				const hit = event.target as Element | null
				if (hit?.closest('button, input, textarea, select')) return
				const source = hit?.closest<HTMLElement>(rowSelector)
				if (!source?.draggable) return
				const row = rows.get(source)
				if (!row) return
				const touch = event.changedTouches[0]
				if (!touch) return
				pending = {
					id: touch.identifier,
					start: touch,
					timer: setTimeout(() => {
						if (!source.isConnected || !source.draggable) {
							reset()
							return
						}
						drag.start(row.model())
						active = {
							point: touch,
							preview: lift(source, touch),
							scroller: scrollParent(element),
						}
						scrollFrame = requestAnimationFrame(scroll)
					}, holdMs),
				}
			},
			{ signal, passive: true },
		)
		element.addEventListener(
			'touchmove',
			(event) => {
				if (!pending) return
				const touch = Array.from(event.changedTouches).find(
					({ identifier }) => identifier === pending?.id,
				)
				if (!touch) return
				if (!active) {
					if (
						Math.hypot(
							touch.clientX - pending.start.clientX,
							touch.clientY - pending.start.clientY,
						) > touchSlop
					)
						reset()
					return
				}
				event.preventDefault()
				active.point = touch
				active.preview.move(touch)
				track(touch)
			},
			{ signal, passive: false },
		)
		element.addEventListener(
			'touchend',
			(event) => {
				if (!pending) return
				const touch = Array.from(event.changedTouches).find(
					({ identifier }) => identifier === pending?.id,
				)
				if (!touch) return
				if (active) {
					event.preventDefault()
					const destination = track(touch)
					if (destination !== undefined)
						drag.drop(destination?.row.model() ?? null)
				}
				reset()
			},
			{ signal, passive: false },
		)
		element.addEventListener('touchcancel', reset, { signal })
		element.addEventListener(
			'contextmenu',
			(event) => {
				if (pending) event.preventDefault()
			},
			{ signal },
		)
		return () => {
			listeners.abort()
			reset()
		}
	}

	return { row, list }
}
